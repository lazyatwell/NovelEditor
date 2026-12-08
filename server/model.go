package main

import (
	"encoding/json"
	"strings"
	"time"
	"unicode/utf8"
)

func allowed(s string, values ...string) bool {
	for _, v := range values {
		if v == s {
			return true
		}
	}
	return false
}
func obj(v any) map[string]any                    { a, _ := v.(map[string]any); return a }
func str(v any) string                            { s, _ := v.(string); return s }
func textField(m map[string]any, key string) bool { _, ok := m[key].(string); return ok }
func validDate(value any) bool {
	_, err := time.Parse(time.RFC3339Nano, str(value))
	return err == nil
}
func number(v any) bool {
	f, ok := v.(float64)
	return ok && f >= 0 && f <= 9007199254740991 && float64(int64(f)) == f
}
func ids(value any, max int) bool {
	items, ok := value.([]any)
	if !ok || len(items) > max {
		return false
	}
	seen := map[string]bool{}
	for _, v := range items {
		s, ok := v.(string)
		if !ok || s == "" || seen[s] {
			return false
		}
		seen[s] = true
	}
	return true
}
func rich(v any, depth int, parent string) bool {
	m := obj(v)
	typ := str(m["type"])
	if depth >= 32 || !allowed(typ, "doc", "paragraph", "heading", "text", "blockquote", "bulletList", "orderedList", "listItem", "hardBreak", "horizontalRule", "codeBlock", "taskList", "taskItem") {
		return false
	}
	children, hasChildren := m["content"].([]any)
	if _, ok := m["content"]; ok && !hasChildren {
		return false
	}
	if (depth == 0) != (typ == "doc") || (allowed(typ, "doc", "blockquote", "bulletList", "orderedList", "listItem", "taskList", "taskItem") && len(children) == 0) {
		return false
	}
	if typ == "text" && (str(m["text"]) == "" || hasChildren) {
		return false
	}
	if attrs, ok := m["attrs"]; ok && obj(attrs) == nil {
		return false
	}
	if typ == "heading" {
		level := obj(m["attrs"])["level"]
		if !number(level) || level.(float64) < 1 || level.(float64) > 6 {
			return false
		}
	}
	if allowed(parent, "heading", "paragraph") && !allowed(typ, "hardBreak", "text") {
		return false
	}
	if allowed(parent, "doc", "blockquote", "listItem", "taskItem") && !allowed(typ, "paragraph", "heading", "blockquote", "bulletList", "orderedList", "codeBlock", "horizontalRule", "taskList") {
		return false
	}
	if allowed(parent, "bulletList", "orderedList") && typ != "listItem" || parent == "taskList" && typ != "taskItem" || parent == "codeBlock" && typ != "text" {
		return false
	}
	if allowed(typ, "hardBreak", "horizontalRule") && (hasChildren || m["text"] != nil) {
		return false
	}
	if allowed(typ, "listItem", "taskItem") && str(obj(children[0])["type"]) != "paragraph" {
		return false
	}
	if raw, ok := m["marks"]; ok {
		marks, ok := raw.([]any)
		if !ok {
			return false
		}
		for _, val := range marks {
			mark := obj(val)
			name := str(mark["type"])
			if !allowed(name, "bold", "italic", "underline", "strike", "code", "link", "highlight", "subscript", "superscript", "textStyle", "annotation") {
				return false
			}
			attrs := obj(mark["attrs"])
			if mark["attrs"] != nil && attrs == nil {
				return false
			}
			if name == "annotation" && !textField(attrs, "id") {
				return false
			}
			if name == "link" {
				href := strings.ToLower(str(attrs["href"]))
				if !strings.HasPrefix(href, "https:") && !strings.HasPrefix(href, "http:") && !strings.HasPrefix(href, "mailto:") {
					return false
				}
			}
		}
	}
	for _, c := range children {
		if !rich(c, depth+1, typ) {
			return false
		}
	}
	return true
}
func chapter(v any) bool {
	m := obj(v)
	if !textField(m, "id") || !textField(m, "title") || !textField(m, "note") || !rich(m["doc"], 0, "") {
		return false
	}
	if indent, ok := m["editableIndent"]; ok {
		if _, ok = indent.(bool); !ok {
			return false
		}
	}
	items, ok := m["comments"].([]any)
	if !ok {
		return false
	}
	seen := map[string]bool{}
	for _, v := range items {
		c := obj(v)
		id := str(c["id"])
		if seen[id] || !textField(c, "id") || !textField(c, "quote") || !textField(c, "text") || !validDate(c["createdAt"]) {
			return false
		}
		seen[id] = true
	}
	return true
}
func validateObject(p keyParts, raw []byte, historyTime *int64) error {
	var v any
	if !utf8.Valid(raw) || json.Unmarshal(raw, &v) != nil {
		return invalid("对象 JSON 无效")
	}
	m := obj(v)
	ok := false
	switch p.kind {
	case "shelf":
		ok = ids(v, 500)
	case "theme":
		// An offline four-theme client may still have an unacknowledged creative preference.
		ok = allowed(str(v), "light", "creative", "oriental", "dark")
	case "comments":
		_, ok = v.(bool)
	case "book":
		ok = str(m["id"]) == p.book && textField(m, "title") && textField(m, "description") && validDate(m["originUpdated"])
	case "order":
		ok = ids(m["chapters"], 10000) && ids(m["characters"], 10000) && ids(m["ideas"], 10000)
	case "outline":
		ok = rich(v, 0, "")
	case "counter":
		ok = number(v)
	case "chapter":
		ok = str(m["id"]) == p.item && chapter(v)
	case "character", "idea":
		field := "name"
		if p.kind == "idea" {
			field = "title"
		}
		ok = str(m["id"]) == p.item && strings.TrimSpace(str(m[field])) != "" && rich(m["doc"], 0, "")
	case "snapshot", "archive":
		ch, list := m["chapters"].([]any)
		t, err := time.Parse(time.RFC3339Nano, str(m["createdAt"]))
		ok = list && len(ch) <= 10000 && err == nil && str(m["id"]) == p.item && textField(m, "label") && (p.kind != "archive" || textField(m, "bookTitle"))
		if ok {
			*historyTime = t.UnixMilli()
			seen := map[string]bool{}
			for _, c := range ch {
				id := str(obj(c)["id"])
				if seen[id] || !chapter(c) {
					ok = false
					break
				}
				seen[id] = true
			}
		}
	case "position":
		pos := obj(m["position"])
		ok = allowed(str(pos["section"]), "writing", "ideas", "characters", "outline") && textField(pos, "bookId") && textField(pos, "chapterId") && textField(pos, "ideaId") && textField(pos, "characterId") && number(pos["anchor"]) && number(pos["head"]) && textField(m, "source") && textField(m, "label")
	}
	if !ok {
		return invalid("同步对象结构无效（" + p.kind + "）")
	}
	return nil
}
