package main

import (
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

var fingerprinted = regexp.MustCompile(`^app/([a-zA-Z0-9_-]+\.[0-9a-f]{10}\.(js|wasm|bin)|browser\.[0-9a-f]{10}/[a-zA-Z0-9_-]+\.js)$`)

// NSH precompresses its release assets. Serve a representation accepted by the
// browser or CDN without spending CPU compressing a runtime on each cold visit.
func representation(root *os.Root, file, accept string) (string, string, bool) {
	weights := map[string]float64{}
	for _, item := range strings.Split(accept, ",") {
		name, params, err := mime.ParseMediaType(strings.TrimSpace(item))
		if err != nil {
			continue
		}
		q := 1.0
		if raw, ok := params["q"]; ok {
			q, err = strconv.ParseFloat(raw, 64)
			if err != nil || !(q >= 0 && q <= 1) {
				continue
			}
		}
		weights[name] = q
	}
	identity, explicit := weights["identity"]
	wildcard, any := weights["*"]
	allowed := identity > 0 || (!explicit && (!any || wildcard > 0))
	best, encoding := file, ""
	bestQ := identity
	for _, variant := range []struct{ name, suffix string }{{"br", ".br"}, {"gzip", ".gz"}} {
		q, ok := weights[variant.name]
		if !ok {
			q = wildcard
		}
		if q <= 0 || q < bestQ || (q == bestQ && encoding != "") {
			continue
		}
		candidate := file + variant.suffix
		if st, err := root.Stat(candidate); err == nil && st.Mode().IsRegular() {
			best, encoding, bestQ, allowed = candidate, variant.name, q, true
		}
	}
	return best, encoding, allowed
}

func assets(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rel := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if rel == "" {
			rel = "index.html"
		}
		if !(rel == "index.html" || rel == "host.js" || rel == "nsh.json" || strings.HasPrefix(rel, "runtime/") || strings.HasPrefix(rel, "app/")) || !filepath.IsLocal(filepath.FromSlash(rel)) {
			http.NotFound(w, r)
			return
		}
		root, err := os.OpenRoot(dir)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer root.Close()
		target := filepath.FromSlash(rel)
		if st, err := root.Stat(target); err != nil || !st.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if fingerprinted.MatchString(rel) {
			w.Header().Set("Vary", "Accept-Encoding")
			file, encoding, ok := representation(root, target, r.Header.Get("Accept-Encoding"))
			if !ok {
				http.Error(w, "no acceptable encoding", http.StatusNotAcceptable)
				return
			}
			contentType := map[string]string{".wasm": "application/wasm", ".js": "text/javascript; charset=utf-8", ".bin": "application/octet-stream"}
			w.Header().Set("Content-Type", contentType[path.Ext(rel)])
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			if encoding != "" {
				w.Header().Set("Content-Encoding", encoding)
			}
			target = file
		}
		file, err := root.Open(target)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		http.ServeContent(w, r, rel, info.ModTime(), file)
	}
}
