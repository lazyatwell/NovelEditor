package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schema string

type service struct {
	db        *sql.DB
	epoch     string
	authSlots chan struct{}
	pushSlots chan struct{}
	limitsMu  sync.Mutex
	limits    map[string]limit
}
type limit struct {
	until time.Time
	count int
}
type fault struct {
	status  int
	message string
}

func (f *fault) Error() string          { return f.message }
func fail(status int, msg string) error { return &fault{status, msg} }
func invalid(msg string) error          { return fail(400, msg) }
func random(size int) string {
	b := make([]byte, size)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func digest(b []byte) string { v := sha256.Sum256(b); return hex.EncodeToString(v[:]) }
func equal(a, b []byte) bool { return subtle.ConstantTimeCompare(a, b) == 1 }
func jsonOut(w http.ResponseWriter, v any) error {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	return json.NewEncoder(w).Encode(v)
}
func decode(r *http.Request, limit int64, target any) error {
	b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil || int64(len(b)) > limit {
		return fail(413, "请求过大或读取失败")
	}
	if err = json.Unmarshal(b, target); err != nil {
		return invalid("无效的 JSON 请求")
	}
	return nil
}

type handler func(http.ResponseWriter, *http.Request) error

func endpoint(fn handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if err := fn(w, r); err != nil {
			var f *fault
			if !errors.As(err, &f) {
				log.Printf("api failure %s %s: %T", r.Method, r.Pattern, err)
				f = &fault{500, "服务暂时未能完成请求"}
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(f.status)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": f.message})
		}
	}
}
func openService(filename string) (*service, error) {
	db, err := sql.Open("sqlite", filename+"?_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=synchronous(FULL)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	good := false
	defer func() {
		if !good {
			db.Close()
		}
	}()
	var mode string
	if err = db.QueryRow("PRAGMA journal_mode=WAL").Scan(&mode); err != nil {
		return nil, err
	}
	if mode != "wal" {
		return nil, fmt.Errorf("SQLite WAL unavailable: %s", mode)
	}
	tx, err := db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var version int
	if err = tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return nil, err
	}
	if version > 1 {
		return nil, fmt.Errorf("unsupported database version %d", version)
	}
	if version == 0 {
		if _, err = tx.Exec(schema); err != nil {
			return nil, err
		}
		if _, err = tx.Exec("INSERT INTO metadata VALUES('epoch',?)", random(16)); err != nil {
			return nil, err
		}
		if _, err = tx.Exec("PRAGMA user_version=1"); err != nil {
			return nil, err
		}
	}
	// This independent table leaves the manuscript schema compatible with the previous release during rollback.
	if _, err = tx.Exec(accessSchema); err != nil {
		return nil, err
	}
	// A side table keeps the previous release's seven-column session inserts compatible.
	if _, err = tx.Exec("CREATE TABLE IF NOT EXISTS mobile_sessions (session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE)"); err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	if _, err = tx.Exec("INSERT OR IGNORE INTO mobile_sessions SELECT id FROM sessions WHERE label='Android' AND seen>? AND created>?", now-30*day, now-90*day); err != nil {
		return nil, err
	}
	s := &service{db: db, authSlots: make(chan struct{}, 1), pushSlots: make(chan struct{}, 1), limits: make(map[string]limit)}
	if err = tx.QueryRow("SELECT value FROM metadata WHERE key='epoch'").Scan(&s.epoch); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	good = true
	return s, nil
}
func (s *service) routes(web, updates string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", endpoint(func(w http.ResponseWriter, r *http.Request) error {
		if err := s.db.PingContext(r.Context()); err != nil {
			return err
		}
		return jsonOut(w, map[string]any{"service": "novel-editor", "protocol": 1})
	}))
	s.authRoutes(mux)
	s.syncRoutes(mux)
	clientCatalog{updates: updates, web: web}.routes(mux)
	return s.protect(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if orig := r.Header.Get("Origin"); orig != "" && strings.HasPrefix(r.URL.Path, "/v1/") {
			scheme := "https"
			if r.TLS == nil {
				scheme = "http"
			}
			if orig != scheme+"://"+r.Host {
				http.Error(w, "origin denied", 403)
				return
			}
		}
		mux.ServeHTTP(w, r)
	}))
}
func run() error {
	command := "serve"
	args := os.Args[1:]
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		command = args[0]
		args = args[1:]
	}
	fs := flag.NewFlagSet(command, flag.ContinueOnError)
	file := fs.String("db", "novel-editor.sqlite", "SQLite database file")
	addr := fs.String("listen", "127.0.0.1:8787", "HTTP(S) address")
	cert := fs.String("cert", "", "TLS certificate chain")
	key := fs.String("key", "", "TLS private key")
	web := fs.String("web", "", "built Web directory")
	updates := fs.String("updates", "updates", "directory containing published web, windows and android releases")
	user := fs.String("user", "", "account for password reset")
	out := fs.String("out", "", "new database snapshot path")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if command == "prune-updates" {
		return (clientCatalog{updates: *updates, web: *web}).prune()
	}
	s, err := openService(*file)
	if err != nil {
		return err
	}
	defer s.db.Close()
	switch command {
	case "invite", "reset-code":
		code, err := s.issueCode(command, *user)
		if err == nil {
			fmt.Println(code)
		}
		return err
	case "backup":
		if *out == "" {
			return errors.New("backup requires -out")
		}
		if _, err := os.Stat(*out); !os.IsNotExist(err) {
			return errors.New("choose a new output file")
		}
		_, err := s.db.Exec("VACUUM INTO ?", *out)
		return err
	case "restore-epoch":
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if _, err = tx.Exec("UPDATE metadata SET value=? WHERE key='epoch'", random(16)); err != nil {
			return err
		}
		if _, err = tx.Exec("DELETE FROM sessions; DELETE FROM codes"); err != nil {
			return err
		}
		return tx.Commit()
	case "serve":
	default:
		return errors.New("expected serve, invite, reset-code, backup, restore-epoch or prune-updates")
	}
	host, _, err := net.SplitHostPort(*addr)
	if err != nil {
		return err
	}
	if (*cert == "") != (*key == "") {
		return errors.New("provide both -cert and -key")
	}
	if *cert == "" && !net.ParseIP(host).IsLoopback() {
		return errors.New("public listeners require TLS")
	}
	server := &http.Server{Addr: *addr, Handler: s.routes(*web, *updates), ReadHeaderTimeout: 8 * time.Second, ReadTimeout: 45 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		closing, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(closing)
	}()
	go s.maintain(ctx)
	log.Printf("novel-editor ready on %s", *addr)
	if *cert != "" {
		if _, err = tls.LoadX509KeyPair(*cert, *key); err != nil {
			return err
		}
		// Load the current pair on handshake so the certificate manager can renew either path.
		server.TLSConfig = &tls.Config{MinVersion: tls.VersionTLS12, GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) {
			pair, err := tls.LoadX509KeyPair(*cert, *key)
			return &pair, err
		}}
		err = server.ListenAndServeTLS("", "")
	} else {
		err = server.ListenAndServe()
	}
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
