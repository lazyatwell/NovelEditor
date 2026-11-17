package main

import (
	"log"
	"net/http"
	"net/netip"
	"strings"
	"time"
)

const failureWindow = int64(5 * 60)
const blockDuration = int64(15 * 60)

const accessSchema = `CREATE TABLE IF NOT EXISTS access_failures(
 ip TEXT NOT NULL, kind TEXT NOT NULL, since INTEGER NOT NULL, failures INTEGER NOT NULL, blocked_until INTEGER NOT NULL,
 PRIMARY KEY(ip,kind)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS access_expiry ON access_failures(since);
 CREATE TABLE IF NOT EXISTS access_events(ip TEXT NOT NULL, kind TEXT NOT NULL, occurred INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS access_window ON access_events(ip,kind,occurred);`

type statusWriter struct {
	http.ResponseWriter
	service     *service
	request     *http.Request
	ip          string
	wroteHeader bool
	blocked     bool
}

func (w *statusWriter) WriteHeader(status int) {
	if w.wroteHeader {
		return
	}
	w.wroteHeader = true
	if kind := failureKind(w.request, status); kind != "" {
		blocked, err := w.service.recordFailure(w.ip, kind)
		if err != nil {
			log.Print("could not persist access failure")
		}
		if blocked {
			w.blocked = true
			denyBlocked(w.ResponseWriter)
			return
		}
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *statusWriter) Write(data []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if w.blocked {
		return len(data), nil
	}
	return w.ResponseWriter.Write(data)
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func sourceAddress(remote string) string {
	addr, err := netip.ParseAddrPort(remote)
	if err != nil {
		return ""
	}
	return addr.Addr().Unmap().String()
}

func (s *service) banUntil(ip string) (int64, error) {
	var end int64
	err := s.db.QueryRow("SELECT coalesce(max(blocked_until),0) FROM access_failures WHERE ip=?", ip).Scan(&end)
	return end, err
}

func (s *service) recordFailure(ip, kind string) (bool, error) {
	threshold := 10
	if kind == "auth" {
		threshold = 3
	}
	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	now := time.Now().Unix()
	var since, until int64
	var count int
	if err = tx.QueryRow("SELECT coalesce(max(blocked_until),0) FROM access_failures WHERE ip=?", ip).Scan(&until); err != nil {
		return false, err
	}
	if until > now {
		return true, nil
	}
	if _, err = tx.Exec("DELETE FROM access_events WHERE ip=? AND kind=? AND occurred<=?", ip, kind, now-failureWindow); err != nil {
		return false, err
	}
	if _, err = tx.Exec("INSERT INTO access_events(ip,kind,occurred) VALUES(?,?,?)", ip, kind, now); err != nil {
		return false, err
	}
	if err = tx.QueryRow("SELECT min(occurred),count(*) FROM access_events WHERE ip=? AND kind=?", ip, kind).Scan(&since, &count); err != nil {
		return false, err
	}
	until = 0
	if count >= threshold {
		until = now + blockDuration
	}
	_, err = tx.Exec(`INSERT INTO access_failures VALUES(?,?,?,?,?) ON CONFLICT(ip,kind) DO UPDATE SET
	since=excluded.since,failures=excluded.failures,blocked_until=excluded.blocked_until`, ip, kind, since, count, until)
	if err != nil {
		return false, err
	}
	if err = tx.Commit(); err != nil {
		return false, err
	}
	return count >= threshold, nil
}

func denyBlocked(w http.ResponseWriter) {
	w.Header().Del("Content-Length")
	w.Header().Del("Retry-After")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusTooManyRequests)
	_, _ = w.Write([]byte(`{"error":"此 IP 已临时封禁"}`))
}

func failureKind(r *http.Request, status int) string {
	if !strings.HasPrefix(r.URL.Path, "/v1/") {
		if (status == 404 || status == 405) && r.URL.Path != "/favicon.ico" &&
			!strings.HasPrefix(r.URL.Path, "/app/") && !strings.HasPrefix(r.URL.Path, "/runtime/") {
			return "api"
		}
		return ""
	}
	if strings.HasPrefix(r.URL.Path, "/v1/auth/") && (status == 400 || status == 401 || status == 403 || status == 413) {
		return "auth"
	}
	switch status {
	case 400, 403, 405, 413:
		return "api"
	case 401:
		if r.Header.Get("Authorization") != "" {
			return "api"
		}
	case 404:
		if r.Pattern == "" || r.Pattern == "GET /" {
			return "api"
		}
	}
	return ""
}

func (s *service) protect(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip := sourceAddress(r.RemoteAddr)
		until, err := s.banUntil(ip)
		if err != nil || ip == "" {
			http.Error(w, "service unavailable", 503)
			return
		}
		now := time.Now().Unix()
		if until > now {
			denyBlocked(w)
			return
		}
		next.ServeHTTP(&statusWriter{ResponseWriter: w, service: s, request: r, ip: ip}, r)
	})
}
