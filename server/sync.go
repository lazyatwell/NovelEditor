package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"
)

const blockSize = 256 * 1024
const objectLimit = 64 << 20
const accountLimit = 256 << 20

// Two-theme clients verify their light fallback just like any other account-owned block.
const legacyLight = `"light"`

var legacyLightHash = digest([]byte(legacyLight))

type mutation struct {
	Key    string   `json:"key"`
	Base   int64    `json:"base,omitempty"`
	Blocks []string `json:"blocks"`
	Rev    int64    `json:"rev,omitempty"`
	At     int64    `json:"at,omitempty"`
}
type operation struct {
	Epoch   string           `json:"epoch"`
	ID      string           `json:"opId"`
	Changes []mutation       `json:"changes"`
	Books   map[string]int64 `json:"books,omitempty"`
}

func (s *service) syncRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /v1/blocks/missing", s.secure(s.missing))
	mux.HandleFunc("PUT /v1/blocks/{hash}", s.secure(s.putBlock))
	mux.HandleFunc("GET /v1/blocks/{hash}", s.secure(s.getBlock))
	mux.HandleFunc("POST /v1/sync/push", s.secure(s.push))
	mux.HandleFunc("GET /v1/sync/bootstrap", s.secure(s.pull))
	mux.HandleFunc("GET /v1/sync/changes", s.secure(s.pull))
}
func (s *service) missing(w http.ResponseWriter, r *http.Request, id identity) error {
	var body struct {
		Hashes []string `json:"hashes"`
	}
	if err := decode(r, 100<<10, &body); err != nil {
		return err
	}
	if len(body.Hashes) > 1024 {
		return invalid("一次最多查询 1024 个块")
	}
	missing := []string{}
	for _, h := range body.Hashes {
		if !tokenOK(h, 32) {
			return invalid("内容摘要无效")
		}
		var has int
		if err := s.db.QueryRow("SELECT EXISTS(SELECT 1 FROM blocks WHERE owner=? AND hash=?)", id.user, h).Scan(&has); err != nil {
			return err
		}
		if has == 0 {
			missing = append(missing, h)
		}
	}
	return jsonOut(w, missing)
}
func (s *service) putBlock(w http.ResponseWriter, r *http.Request, id identity) error {
	h := r.PathValue("hash")
	b, err := io.ReadAll(io.LimitReader(r.Body, blockSize+1))
	if err != nil {
		return invalid("读取内容失败")
	}
	if len(b) > blockSize {
		return fail(413, "单块超过 256 KiB")
	}
	if len(b) == 0 || digest(b) != h {
		return invalid("内容摘要不符")
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.Exec("INSERT OR IGNORE INTO blocks VALUES(?,?,?,?)", id.user, h, b, time.Now().Unix())
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		var used int64
		if err = tx.QueryRow("SELECT sum(length(bytes)) FROM blocks WHERE owner=?", id.user).Scan(&used); err != nil {
			return err
		}
		if used > accountLimit {
			return fail(507, "账号同步空间已满，原稿保存在本机")
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}
func (s *service) getBlock(w http.ResponseWriter, r *http.Request, id identity) error {
	var b []byte
	err := s.db.QueryRow("SELECT bytes FROM blocks WHERE owner=? AND hash=?", id.user, r.PathValue("hash")).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return fail(404, "内容块不存在")
	}
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	_, err = w.Write(b)
	return err
}

type keyParts struct{ kind, book, item string }

func splitKey(k string) (keyParts, error) {
	var a []string
	if len(k) > 8192 || json.Unmarshal([]byte(k), &a) != nil || len(a) < 1 || len(a) > 3 {
		return keyParts{}, invalid("对象标识无效")
	}
	var p keyParts
	p.kind = a[0]
	n := 0
	switch p.kind {
	case "shelf", "theme", "comments":
		n = 1
	case "archive", "position":
		n = 2
		if len(a) > 1 {
			p.item = a[1]
		}
	case "book", "order", "outline":
		n = 2
		if len(a) > 1 {
			p.book = a[1]
		}
	case "chapter", "character", "idea", "counter", "snapshot":
		n = 3
		if len(a) > 2 {
			p.book = a[1]
			p.item = a[2]
		}
	default:
		return p, invalid("未知对象类型")
	}
	if len(a) != n {
		return p, invalid("对象标识格式无效")
	}
	for _, v := range a {
		if v == "" {
			return p, invalid("空对象标识")
		}
	}
	canonical, _ := encodeJSON(a)
	if string(canonical) != k {
		return p, invalid("对象标识未规范化")
	}
	return p, nil
}
func encodeJSON(v any) ([]byte, error) {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	err := e.Encode(v)
	return bytes.TrimSuffix(b.Bytes(), []byte{'\n'}), err
}
func keyOf(parts ...string) string { b, _ := encodeJSON(parts); return string(b) }

type prepared struct {
	p           keyParts
	manifest    string
	historyTime int64
}

func (s *service) prepare(owner string, ch mutation, total *int64) (prepared, error) {
	p, err := splitKey(ch.Key)
	if err != nil {
		return prepared{}, err
	}
	manifest, _ := json.Marshal(ch.Blocks)
	v := prepared{p, string(manifest), 0}
	if ch.Blocks == nil {
		return v, nil
	}
	if len(ch.Blocks) == 0 || len(ch.Blocks) > 1024 {
		return v, invalid("内容清单无效")
	}
	var raw bytes.Buffer
	for _, h := range ch.Blocks {
		if !tokenOK(h, 32) {
			return v, invalid("内容块摘要无效")
		}
		var b []byte
		err := s.db.QueryRow("SELECT bytes FROM blocks WHERE owner=? AND hash=?", owner, h).Scan(&b)
		if errors.Is(err, sql.ErrNoRows) {
			return v, fail(422, "内容块尚未上传")
		}
		if err != nil {
			return v, err
		}
		*total += int64(len(b))
		if raw.Len()+len(b) > objectLimit || *total > 128<<20 {
			return v, fail(413, "单次同步内容过大")
		}
		raw.Write(b)
	}
	err = validateObject(p, raw.Bytes(), &v.historyTime)
	return v, err
}
func (s *service) push(w http.ResponseWriter, r *http.Request, id identity) error {
	select {
	case s.pushSlots <- struct{}{}:
		defer func() { <-s.pushSlots }()
	case <-r.Context().Done():
		return r.Context().Err()
	}
	var op operation
	if err := decode(r, 8<<20, &op); err != nil {
		return err
	}
	if op.Epoch != s.epoch {
		return fail(410, "同步代次已变更")
	}
	if !tokenOK(op.ID, 16) || len(op.Changes) == 0 || len(op.Changes) > 30000 {
		return invalid("同步操作无效")
	}
	payload, _ := json.Marshal(op)
	hash := digest(payload)
	lookup := func(row *sql.Row) (int64, bool, error) {
		var old string
		var rev int64
		err := row.Scan(&old, &rev)
		if errors.Is(err, sql.ErrNoRows) {
			return 0, false, nil
		}
		if err == nil && old != hash {
			return 0, false, invalid("操作号已用于另一份内容")
		}
		return rev, err == nil, err
	}
	const receipt = "SELECT digest,rev FROM receipts WHERE owner=? AND device=? AND operation=?"
	reply := func(rev int64) error { return jsonOut(w, map[string]int64{"rev": rev}) }
	if rev, ok, err := lookup(s.db.QueryRow(receipt, id.user, id.device, op.ID)); err != nil {
		return err
	} else if ok {
		return reply(rev)
	}
	compiled := make(map[string]prepared, len(op.Changes))
	var total int64
	for _, ch := range op.Changes {
		if _, dup := compiled[ch.Key]; dup || ch.Base < 0 {
			return invalid("重复对象或版本无效")
		}
		v, err := s.prepare(id.user, ch, &total)
		if err != nil {
			return err
		}
		if v.p.kind == "position" && v.p.item != id.device {
			return fail(403, "只能更新本设备续写位置")
		}
		compiled[ch.Key] = v
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var sessionExists int
	if err = tx.QueryRow("SELECT count(*) FROM sessions WHERE id=? AND user_id=?", id.session, id.user).Scan(&sessionExists); err != nil {
		return err
	}
	if sessionExists != 1 {
		return fail(401, "请重新登录")
	}
	if rev, ok, err := lookup(tx.QueryRow(receipt, id.user, id.device, op.ID)); err != nil {
		return err
	} else if ok {
		return reply(rev)
	}
	var next int64
	if err = tx.QueryRow("SELECT head+1 FROM users WHERE id=?", id.user).Scan(&next); err != nil {
		return err
	}
	clash := func() error { return fail(409, "云端有新版本，请取回两端修改") }
	for book, base := range op.Books {
		var rev int64
		if err = tx.QueryRow("SELECT coalesce(max(rev),0) FROM versions WHERE owner=? AND book=?", id.user, book).Scan(&rev); err != nil {
			return err
		}
		if base != rev {
			return clash()
		}
	}
	now := time.Now().UnixMilli()
	pruneGroups := map[string]bool{}
	directories := map[string]bool{}
	for _, ch := range op.Changes {
		v := compiled[ch.Key]
		var current int64
		var wasLive bool
		if err = tx.QueryRow("SELECT coalesce(max(rev),0),coalesce(manifest!='null',0) FROM versions WHERE owner=? AND key=?", id.user, ch.Key).Scan(&current, &wasLive); err != nil {
			return err
		}
		if current != ch.Base {
			return clash()
		}
		changedPresence := wasLive != (ch.Blocks != nil)
		if v.p.kind == "shelf" || v.p.kind == "book" && changedPresence {
			directories[""] = true
		}
		if v.p.kind == "order" || changedPresence && allowed(v.p.kind, "chapter", "character", "idea", "book") {
			directories[v.p.book] = true
		}
		if v.p.kind == "book" && ch.Blocks == nil {
			if _, ok := op.Books[v.p.book]; !ok {
				return invalid("删除作品需要整书基线")
			}
		}
		if v.p.book != "" && v.p.kind != "book" && ch.Blocks != nil {
			parent := keyOf("book", v.p.book)
			if entry, ok := compiled[parent]; ok {
				if entry.manifest == "null" {
					return clash()
				}
			} else {
				var m string
				err := tx.QueryRow("SELECT manifest FROM versions WHERE owner=? AND key=? ORDER BY rev DESC LIMIT 1", id.user, parent).Scan(&m)
				if errors.Is(err, sql.ErrNoRows) || m == "null" {
					return clash()
				}
				if err != nil {
					return err
				}
			}
		}
		// Blocks may have aged out between validation and the writer transaction.
		var missing int
		if err = tx.QueryRow("SELECT count(*) FROM json_each(?) j WHERE j.value IS NOT NULL AND NOT EXISTS(SELECT 1 FROM blocks WHERE owner=? AND hash=j.value)", v.manifest, id.user).Scan(&missing); err != nil {
			return err
		}
		if missing != 0 {
			return fail(422, "请重新上传过期的块")
		}
		if _, err = tx.Exec("INSERT INTO versions(owner,key,book,rev,manifest,changed,history_time) VALUES(?,?,?,?,?,?,?)", id.user, ch.Key, v.p.book, next, v.manifest, now, v.historyTime); err != nil {
			return err
		}
		if v.p.kind == "snapshot" || v.p.kind == "archive" {
			pruneGroups[v.p.book] = true
		}
	}
	for book := range directories {
		if err = validateDirectory(tx, id.user, book); err != nil {
			return err
		}
	}
	for book := range pruneGroups { // Each deleted-book shelf and each live book retain ten independent history records.
		_, err = tx.Exec(`WITH ranked AS (
   SELECT key,manifest,history_time,rev,row_number() OVER(PARTITION BY key ORDER BY rev DESC) AS recent
   FROM versions WHERE owner=? AND book=? AND json_extract(key,'$[0]') IN ('archive','snapshot')
  ) INSERT INTO versions(owner,key,book,rev,manifest,changed,history_time)
   SELECT ?,key,?,?,'null',?,0 FROM (SELECT key FROM ranked WHERE recent=1 AND manifest!='null'
   ORDER BY history_time DESC,rev DESC,key LIMIT -1 OFFSET 10) WHERE true
   ON CONFLICT(owner,key,rev) DO UPDATE SET manifest='null',history_time=0`, id.user, book, id.user, book, next, now)
		if err != nil {
			return err
		}
	}
	if _, err = tx.Exec("UPDATE users SET head=? WHERE id=?", next, id.user); err != nil {
		return err
	}
	if _, err = tx.Exec("INSERT INTO receipts VALUES(?,?,?,?,?)", id.user, id.device, op.ID, hash, next); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	return reply(next)
}
func (s *service) pull(w http.ResponseWriter, r *http.Request, id identity) error {
	q := r.URL.Query()
	var head, floor int64
	if err := s.db.QueryRow("SELECT head,floor FROM users WHERE id=?", id.user).Scan(&head, &floor); err != nil {
		return err
	}
	through := head
	var err error
	if q.Has("through") {
		through, err = strconv.ParseInt(q.Get("through"), 10, 64)
		if err != nil || through < 0 || through > head {
			return invalid("快照上界无效")
		}
	}
	if (q.Has("epoch") && q.Get("epoch") != s.epoch) || through < floor {
		return fail(410, "需要重新核对云端书架")
	}
	rowsAfter := int64(0)
	var rows *sql.Rows
	bootstrap := r.URL.Path == "/v1/sync/bootstrap"
	cursor := through
	if bootstrap {
		rows, err = s.db.Query("SELECT key,manifest,max(rev),changed FROM versions WHERE owner=? AND key>? AND rev<=? GROUP BY key ORDER BY key LIMIT 128", id.user, q.Get("key"), through)
	} else {
		rowsAfter, err = strconv.ParseInt(q.Get("after"), 10, 64)
		if err != nil || rowsAfter < 0 || rowsAfter > through {
			return invalid("同步游标无效")
		}
		if rowsAfter < floor {
			return fail(410, "需要重新核对云端书架")
		}
		var first sql.NullInt64
		if err = s.db.QueryRow("SELECT min(rev) FROM versions WHERE owner=? AND rev>? AND rev<=?", id.user, rowsAfter, through).Scan(&first); err != nil {
			return err
		}
		if first.Valid {
			cursor = first.Int64
		}
		query := "SELECT key,manifest,rev,changed FROM versions WHERE owner=? AND rev>? AND rev<=?"
		args := []any{id.user, rowsAfter, cursor}
		if q.Get("themes") == "3" && q.Get("refreshTheme") == "1" {
			// On upgrade, refresh just the cached theme at this page's revision.
			query += " UNION SELECT * FROM (SELECT key,manifest,rev,changed FROM versions WHERE owner=? AND key=? AND rev<=? ORDER BY rev DESC LIMIT 1)"
			args = append(args, id.user, keyOf("theme"), cursor)
		}
		rows, err = s.db.Query(query+" ORDER BY key", args...)
	}
	if err != nil {
		return err
	}
	defer rows.Close()
	changes := []mutation{}
	for rows.Next() {
		var ch mutation
		var raw string
		if err = rows.Scan(&ch.Key, &raw, &ch.Rev, &ch.At); err != nil {
			return err
		}
		if err = json.Unmarshal([]byte(raw), &ch.Blocks); err != nil {
			return err
		}
		changes = append(changes, ch)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if err = rows.Close(); err != nil {
		return err
	}
	if q.Get("themes") != "3" {
		for i := range changes {
			ch := &changes[i]
			if ch.Key != keyOf("theme") || ch.Blocks == nil {
				continue
			}
			manifest, _ := json.Marshal(ch.Blocks)
			var theme string
			err = s.db.QueryRow(`SELECT json_extract(group_concat(CAST(b.bytes AS TEXT), '' ORDER BY CAST(j.key AS INTEGER)), '$')
				FROM json_each(?) j JOIN blocks b ON b.owner=? AND b.hash=j.value`, string(manifest), id.user).Scan(&theme)
			if err != nil {
				return err
			}
			if theme != "light" && theme != "dark" {
				if _, err := s.db.Exec("INSERT OR IGNORE INTO blocks(owner,hash,bytes,created) VALUES(?,?,?,?)", id.user, legacyLightHash, []byte(legacyLight), time.Now().Unix()); err != nil {
					return err
				}
				ch.Blocks = []string{legacyLightHash}
			}
		}
	}
	nextKey := ""
	if bootstrap && len(changes) == 128 {
		nextKey = changes[len(changes)-1].Key
	}
	return jsonOut(w, map[string]any{"epoch": s.epoch, "through": through, "cursor": cursor, "nextKey": nextKey, "changes": changes})
}
func (s *service) maintain(ctx context.Context) {
	ticker := time.NewTicker(6 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			now := time.Now().Unix()
			tx, err := s.db.BeginTx(ctx, nil)
			if err != nil {
				continue
			}
			statements := []struct {
				sql  string
				args []any
			}{
				{"DELETE FROM codes WHERE expires<?", []any{now}},
				{"DELETE FROM access_failures WHERE since<=? AND blocked_until<=?", []any{now - failureWindow, now}},
				{"DELETE FROM access_events WHERE occurred<=?", []any{now - failureWindow}},
				{"DELETE FROM sessions WHERE NOT " + validSession, []any{now - 30*day, now - 90*day}},
				{"UPDATE users SET floor=max(floor,coalesce((SELECT max(rev) FROM versions WHERE owner=users.id AND changed<?),0))", []any{(now - 30*day) * 1000}},
				{"DELETE FROM versions AS v WHERE EXISTS(SELECT 1 FROM versions AS newer JOIN users u ON u.id=newer.owner WHERE newer.owner=v.owner AND newer.key=v.key AND newer.rev>v.rev AND newer.rev<=u.floor)", nil},
				{"DELETE FROM blocks AS b WHERE created<? AND hash!=? AND NOT EXISTS(SELECT 1 FROM versions v,json_each(v.manifest) j WHERE v.owner=b.owner AND j.value=b.hash)", []any{now - day, legacyLightHash}},
			}
			for _, st := range statements {
				if _, err = tx.ExecContext(ctx, st.sql, st.args...); err != nil {
					break
				}
			}
			if err == nil {
				_ = tx.Commit()
			} else {
				_ = tx.Rollback()
			}
		}
	}
}
