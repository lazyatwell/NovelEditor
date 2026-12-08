package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

var clientPackages = map[string]string{"windows": "NovelEditor-Windows-x64.zip", "android": "NovelEditor.apk"}

type clientCatalog struct{ updates, web string }
type clientRelease struct {
	Version string `json:"version,omitempty"`
	Build   int    `json:"build"`
	Stamp   string `json:"stamp"`
	dir     string
}

func (v clientRelease) tag() string { return strconv.Itoa(v.Build) + "-" + v.Stamp }

// A hidden staging directory becomes discoverable with a single rename.
func parseRelease(tag string) *clientRelease {
	num, stamp, ok := strings.Cut(tag, "-")
	build, err := strconv.Atoi(num)
	if !ok || err != nil || build < 1 || build > 2100000000 || strconv.Itoa(build) != num {
		return nil
	}
	if _, err := time.Parse("060102_1504", stamp); err != nil || len(stamp) != 11 {
		return nil
	}
	return &clientRelease{Build: build, Stamp: stamp}
}

func nonemptyFile(path string) bool {
	s, err := os.Lstat(path)
	return err == nil && s.Mode().IsRegular() && s.Size() > 0
}

func webRelease(dir string) *clientRelease {
	if dir == "" || !nonemptyFile(filepath.Join(dir, "index.html")) ||
		!nonemptyFile(filepath.Join(dir, "app", "manifest.webmanifest")) {
		return nil
	}
	return releaseMarker(dir)
}

func releaseMarker(dir string) *clientRelease {
	marker := filepath.Join(dir, "release.json")
	if info, err := os.Lstat(marker); err != nil || !info.Mode().IsRegular() || info.Size() > 1024 {
		return nil
	}
	var v clientRelease
	data, err := os.ReadFile(marker)
	if err != nil || json.Unmarshal(data, &v) != nil || parseRelease(v.tag()) == nil {
		return nil
	}
	v.dir = dir
	return &v
}

func (c clientCatalog) published(target, tag string) *clientRelease {
	v := parseRelease(tag)
	if v == nil || c.updates == "" {
		return nil
	}
	v.dir = filepath.Join(c.updates, target, tag)
	if s, err := os.Lstat(v.dir); err != nil || !s.IsDir() {
		return nil
	}
	if target == "web" {
		if site := webRelease(v.dir); site != nil && site.tag() == tag {
			return site
		}
	} else if file, ok := clientPackages[target]; ok && nonemptyFile(filepath.Join(v.dir, file)) {
		if _, err := os.Lstat(filepath.Join(v.dir, "release.json")); errors.Is(err, os.ErrNotExist) {
			return v // Packages published before the version field had no marker.
		}
		if info := releaseMarker(v.dir); info != nil && info.tag() == tag {
			return info
		}
	}
	return nil
}

func (v clientRelease) newerThan(other *clientRelease) bool {
	return other == nil || v.Build > other.Build || (v.Build == other.Build && v.Stamp > other.Stamp)
}

func (c clientCatalog) latest(target string) *clientRelease {
	var best *clientRelease
	if target == "web" {
		best = webRelease(c.web)
	}
	entries, _ := os.ReadDir(filepath.Join(c.updates, target))
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		v := parseRelease(entry.Name())
		if v == nil || !v.newerThan(best) {
			continue
		}
		if v = c.published(target, entry.Name()); v != nil {
			best = v
		}
	}
	return best
}

// Run under the deployment lock, after a successful service switch or an atomic client upload.
func (c clientCatalog) prune() error {
	info, err := os.Lstat(c.updates)
	if err != nil || !info.IsDir() {
		return fmt.Errorf("expected updates directory at %q", c.updates)
	}
	for _, target := range []string{"web", "windows", "android"} {
		dir := filepath.Join(c.updates, target)
		info, err := os.Lstat(dir)
		if err != nil || !info.IsDir() {
			return fmt.Errorf("expected platform directory at %q", dir)
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			return err
		}
		best := c.latest(target)
		if best == nil {
			continue
		}
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			old := c.published(target, entry.Name())
			if old != nil && best.newerThan(old) {
				if err := os.RemoveAll(old.dir); err != nil {
					return err
				}
				fmt.Printf("Removed superseded %s release %s\n", target, old.tag())
			}
		}
	}
	return nil
}

func (c clientCatalog) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/updates/{platform}", endpoint(func(w http.ResponseWriter, r *http.Request) error {
		target := r.PathValue("platform")
		if _, ok := clientPackages[target]; !ok && target != "web" {
			return fail(404, "未知客户端")
		}
		return jsonOut(w, c.latest(target))
	}))
	mux.HandleFunc("GET /v1/updates/{platform}/{tag}/{file}", func(w http.ResponseWriter, r *http.Request) {
		target := r.PathValue("platform")
		name, ok := clientPackages[target]
		if !ok || name != r.PathValue("file") {
			http.NotFound(w, r)
			return
		}
		v := c.published(target, r.PathValue("tag"))
		if v == nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
		if target == "android" {
			w.Header().Set("Content-Type", "application/vnd.android.package-archive")
		} else {
			w.Header().Set("Content-Type", "application/zip")
		}
		// The API deadline is too short for a full APK over a mobile connection. ServeFile also supports resume.
		_ = http.NewResponseController(w).SetWriteDeadline(time.Time{})
		http.ServeFile(w, r, filepath.Join(v.dir, name))
	})
	mux.HandleFunc("GET /_releases/{tag}/{asset...}", func(w http.ResponseWriter, r *http.Request) {
		tag := r.PathValue("tag")
		v := c.published("web", tag)
		if v == nil {
			v = webRelease(c.web)
		}
		if v == nil || v.tag() != tag || !strings.HasPrefix(r.PathValue("asset"), "app/") {
			http.NotFound(w, r)
			return
		}
		http.StripPrefix("/_releases/"+tag, assets(v.dir)).ServeHTTP(w, r)
	})
	mux.HandleFunc("GET /", c.serveWeb)
}

func (c clientCatalog) serveWeb(w http.ResponseWriter, r *http.Request) {
	dir := c.web
	v := c.latest("web")
	if v != nil {
		dir = v.dir
		if r.URL.Path == "/" || r.URL.Path == "/index.html" {
			index, err := os.ReadFile(filepath.Join(dir, "index.html"))
			if err != nil {
				http.NotFound(w, r)
				return
			}
			// Keep this page's chunks on its release even if the operator publishes during startup.
			index = bytes.Replace(index, []byte(`<base href="./app/">`), []byte(`<base href="/_releases/`+v.tag()+`/app/">`), 1)
			w.Header().Set("Cache-Control", "no-store")
			http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
			return
		}
	}
	if dir == "" {
		http.NotFound(w, r)
		return
	}
	assets(dir).ServeHTTP(w, r)
}
