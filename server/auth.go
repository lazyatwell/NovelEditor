package main

import (
	"database/sql"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

type identity struct{ user, device, session, name string }
type authForm struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Code     string `json:"code"`
	Device   string `json:"device"`
	Label    string `json:"label"`
	Mobile   bool   `json:"mobile"`
}

const day = int64(86400)

// Revocation always deletes the session row. Only desktop sessions age out.
const validSession = `(sessions.id IN (SELECT session_id FROM mobile_sessions) OR (sessions.seen>? AND sessions.created>?))`

func tokenOK(value string, n int) bool {
	if len(value) != 2*n {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}
func nameOf(s string) string { return strings.ToLower(strings.TrimSpace(s)) }
func (s *service) issueCode(purpose, name string) (string, error) {
	var owner any
	expires := time.Now().Unix() + 7*day
	if purpose == "reset-code" {
		var id string
		if err := s.db.QueryRow("SELECT id FROM users WHERE name=?", nameOf(name)).Scan(&id); err != nil {
			return "", err
		}
		owner = id
		expires = time.Now().Unix() + 1800
	}
	code := random(20)
	_, err := s.db.Exec("INSERT INTO codes VALUES(?,?,?,?)", digest([]byte(code)), purpose, owner, expires)
	return code, err
}
func (s *service) attempt(key string, max int) bool {
	s.limitsMu.Lock()
	defer s.limitsMu.Unlock()
	now := time.Now()
	if len(s.limits) > 4096 {
		for k, v := range s.limits {
			if !v.until.After(now) {
				delete(s.limits, k)
			}
		}
		if _, ok := s.limits[key]; !ok && len(s.limits) > 4096 {
			return false
		}
	}
	v := s.limits[key]
	if !now.Before(v.until) {
		v = limit{until: now.Add(time.Minute)}
	}
	v.count++
	s.limits[key] = v
	return v.count <= max
}
func (s *service) authRoutes(mux *http.ServeMux) {
	for _, action := range []string{"login", "register"} {
		mux.HandleFunc("POST /v1/auth/"+action, endpoint(func(w http.ResponseWriter, r *http.Request) error { return s.authenticate(w, r, action, identity{}) }))
	}
	mux.HandleFunc("POST /v1/auth/reset", s.secure(func(w http.ResponseWriter, r *http.Request, id identity) error {
		return s.authenticate(w, r, "reset", id)
	}))
	mux.HandleFunc("GET /v1/me", s.secure(func(w http.ResponseWriter, r *http.Request, id identity) error {
		return jsonOut(w, map[string]string{"user": id.user, "username": id.name, "device": id.device, "session": id.session})
	}))
	mux.HandleFunc("POST /v1/auth/logout", s.secure(func(w http.ResponseWriter, r *http.Request, id identity) error {
		_, err := s.db.Exec("DELETE FROM sessions WHERE id=? AND user_id=?", id.session, id.user)
		if err == nil {
			w.WriteHeader(204)
		}
		return err
	}))
	mux.HandleFunc("GET /v1/sessions", s.secure(func(w http.ResponseWriter, r *http.Request, id identity) error {
		rows, err := s.db.Query("SELECT id,label,seen FROM sessions WHERE user_id=? AND "+validSession+" ORDER BY seen DESC", id.user, time.Now().Unix()-30*day, time.Now().Unix()-90*day)
		if err != nil {
			return err
		}
		defer rows.Close()
		list := []map[string]any{}
		for rows.Next() {
			var sid, label string
			var seen int64
			if err := rows.Scan(&sid, &label, &seen); err != nil {
				return err
			}
			list = append(list, map[string]any{"id": sid, "label": label, "seen": seen, "current": sid == id.session})
		}
		if err := rows.Err(); err != nil {
			return err
		}
		return jsonOut(w, list)
	}))
	mux.HandleFunc("DELETE /v1/sessions/{id}", s.secure(func(w http.ResponseWriter, r *http.Request, id identity) error {
		_, err := s.db.Exec("DELETE FROM sessions WHERE user_id=? AND id=?", id.user, r.PathValue("id"))
		if err == nil {
			w.WriteHeader(204)
		}
		return err
	}))
}
func (s *service) secure(next func(http.ResponseWriter, *http.Request, identity) error) http.HandlerFunc {
	return endpoint(func(w http.ResponseWriter, r *http.Request) error {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || !tokenOK(token, 32) {
			return fail(401, "请重新登录")
		}
		var id identity
		var seen int64
		now := time.Now().Unix()
		err := s.db.QueryRow("SELECT sessions.id,user_id,device,users.name,seen FROM sessions JOIN users ON users.id=user_id WHERE sessions.digest=? AND "+validSession, digest([]byte(token)), now-30*day, now-90*day).Scan(&id.session, &id.user, &id.device, &id.name, &seen)
		if errors.Is(err, sql.ErrNoRows) {
			return fail(401, "会话已过期，请重新登录")
		}
		if err != nil {
			return err
		}
		if now-seen > 300 {
			if _, err = s.db.Exec("UPDATE sessions SET seen=? WHERE id=?", now, id.session); err != nil {
				return err
			}
		}
		return next(w, r, id)
	})
}
func (s *service) authenticate(w http.ResponseWriter, r *http.Request, action string, caller identity) error {
	var form authForm
	if err := decode(r, 8192, &form); err != nil {
		return err
	}
	name := nameOf(form.Username)
	if action == "reset" {
		if name != "" && name != caller.name {
			return fail(403, "仅可重设当前账号的密码")
		}
		name = caller.name
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if !s.attempt("ip:"+host, 48) || !s.attempt("user:"+name, 16) {
		return fail(429, "尝试过于频繁，请稍后再试")
	}
	// Older clients can still authenticate credentials created before the form limit.
	// New credentials are capped here as well as in the account UI.
	if len(name) < 2 || strings.ContainsAny(name, "\x00\r\n\t") || len(form.Password) < 10 ||
		(action == "register" && utf8.RuneCountInString(name) > 50) ||
		(action != "login" && utf8.RuneCountInString(form.Password) > 50) || utf8.RuneCountInString(form.Code) > 50 {
		return invalid("用户名、密码和一次性码最多 50 个字符，密码至少 10 字节")
	}
	if action != "reset" && (!tokenOK(form.Device, 16) || utf8.RuneCountInString(form.Label) > 80) {
		return invalid("设备信息无效")
	}
	select {
	case s.authSlots <- struct{}{}:
		defer func() { <-s.authSlots }()
	default:
		return fail(429, "登录服务繁忙，请稍后重试")
	}
	var uid string
	var salt, oldHash []byte
	var purpose string
	if action == "register" {
		purpose = "invite"
	} else if action == "reset" {
		purpose = "reset-code"
	}
	codeHash := digest([]byte(form.Code))
	now := time.Now().Unix()
	if purpose != "" {
		if !tokenOK(form.Code, 20) {
			return invalid("一次性码无效或已过期")
		}
		var target sql.NullString
		if err := s.db.QueryRow("SELECT user_id FROM codes WHERE digest=? AND purpose=? AND expires>?", codeHash, purpose, now).Scan(&target); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return invalid("一次性码无效或已过期")
			}
			return err
		}
		uid = target.String
		if action == "reset" && uid != caller.user {
			return invalid("重置码与当前账号不匹配")
		}
	}
	if action == "login" {
		err := s.db.QueryRow("SELECT id,salt,password FROM users WHERE name=?", name).Scan(&uid, &salt, &oldHash)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if salt == nil {
			salt = make([]byte, 16)
		}
	} else {
		salt, _ = hex.DecodeString(random(16))
	}
	hash := argon2.IDKey([]byte(form.Password), salt, 3, 64*1024, 1, 32)
	if action == "login" && !equal(hash, oldHash) {
		return fail(401, "用户名或密码不正确")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if action == "reset" {
		var valid int
		if err := tx.QueryRow("SELECT count(*) FROM sessions WHERE id=? AND user_id=? AND "+validSession, caller.session, caller.user, now-30*day, now-90*day).Scan(&valid); err != nil {
			return err
		}
		if valid != 1 {
			return fail(401, "请重新登录")
		}
	}
	if purpose != "" {
		res, err := tx.Exec("DELETE FROM codes WHERE digest=? AND purpose=? AND expires>?", codeHash, purpose, time.Now().Unix())
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			return invalid("一次性码已使用")
		}
	}
	switch action {
	case "register":
		uid = random(16)
		res, err := tx.Exec("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?) ON CONFLICT(name) DO NOTHING", uid, name, salt, hash)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			return fail(409, "用户名已被使用")
		}
	case "reset":
		res, err := tx.Exec("UPDATE users SET salt=?,password=? WHERE id=? AND name=?", salt, hash, uid, name)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			return invalid("重置码与账号不匹配")
		}
		if _, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", uid); err != nil {
			return err
		}
		if _, err = tx.Exec("DELETE FROM codes WHERE user_id=?", uid); err != nil {
			return err
		}
		if err = tx.Commit(); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	case "login":
		var match int
		if err := tx.QueryRow("SELECT count(*) FROM users WHERE id=? AND password=?", uid, hash).Scan(&match); err != nil {
			return err
		}
		if match != 1 {
			return fail(401, "请重新登录")
		}
	}
	sid, token := random(16), random(32)
	_, err = tx.Exec("INSERT INTO sessions VALUES(?,?,?,?,?,?,?)", sid, digest([]byte(token)), uid, form.Device, form.Label, now, now)
	if err != nil {
		return err
	}
	if form.Mobile || form.Label == "Android" {
		if _, err = tx.Exec("INSERT INTO mobile_sessions(session_id) VALUES(?)", sid); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	return jsonOut(w, map[string]string{"token": token, "user": uid, "username": name, "session": sid, "device": form.Device})
}
