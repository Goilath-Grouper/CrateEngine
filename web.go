package main

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// What itch.io allows in one browser game. Other sites ask for about the same.
const webFiles, webOne, webAll = 1000, 200 << 20, 500 << 20

var reLib = regexp.MustCompile(`^lib/[\w-]+\.glb$`)

// webGame gathers everything a browser needs to run a game, by file name.
func webGame(id string, models []string) (map[string][]byte, error) {
	var z bytes.Buffer
	if err := packProject(&z, id, "cover.jpg"); err != nil {
		return nil, err
	}
	r, err := zip.NewReader(bytes.NewReader(z.Bytes()), int64(z.Len()))
	if err != nil {
		return nil, err
	}
	out, names := map[string][]byte{}, map[string]string{}
	for _, f := range r.File {
		x, err := f.Open()
		if err != nil {
			return nil, err
		}
		b, err := io.ReadAll(x)
		x.Close()
		if err != nil {
			return nil, err
		}
		n := f.Name
		if s, ok := strings.CutPrefix(n, "files/"); ok { // plain names: some sites mix up capitals, spaces and accents
			n = fmt.Sprintf("files/%d%s", len(names)+1, strings.ToLower(filepath.Ext(s)))
			names["assets/"+s] = n
		}
		out[n] = b
	}
	for _, m := range models {
		if !reLib.MatchString(m) {
			continue
		}
		b, err := webFS.ReadFile("web/" + m)
		if err != nil {
			continue
		}
		out[m] = b
	}
	for _, n := range []string{"game.js", "game.css", "licenses.txt"} {
		if out[n], err = webFS.ReadFile("web/" + n); err != nil {
			return nil, err
		}
	}
	var p struct{ Name, UID string }
	json.Unmarshal(out["game.json"], &p)
	if p.Name == "" {
		p.Name = "Game"
	}
	if p.UID == "" {
		p.UID = id
	}
	about, _ := json.Marshal(M{"id": p.UID, "files": names}) // < and > come out as \u003c, so it is safe inside the page
	page, err := webFS.ReadFile("web/game.html")
	if err != nil {
		return nil, err
	}
	s := strings.Replace(string(page), "<title>Game</title>", `<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><meta name="mobile-web-app-capable" content="yes"><meta property="og:title" content="`+html.EscapeString(p.Name)+`"><meta property="og:image" content="cover.jpg"><title>`+html.EscapeString(p.Name)+`</title>`, 1)
	s = strings.Replace(s, `<script src="game.js">`, `<script>window.CRATE_WEB=`+string(about)+`</script><script src="game.js">`, 1)
	if !strings.Contains(s, "CRATE_WEB") || !strings.Contains(s, "viewport") {
		return nil, errors.New("the game page couldn't be made")
	}
	out["index.html"] = []byte(s)
	all := 0
	for n, b := range out {
		if all += len(b); len(b) > webOne {
			for a, k := range names {
				if k == n {
					n = strings.TrimPrefix(a, "assets/")
				}
			}
			return nil, fmt.Errorf("%s is %d MB, and websites take files up to 200 MB. Make it smaller first", n, len(b)>>20)
		}
	}
	if all > webAll || len(out) > webFiles {
		return nil, fmt.Errorf("the game is %d MB in %d files. Websites like itch.io take up to 500 MB and 1,000 files", all>>20, len(out))
	}
	return out, nil
}

// exportWeb makes the .zip that sites such as itch.io ask for.
func exportWeb(id string, models []string) (string, error) {
	g, err := webGame(id, models)
	if err != nil {
		return "", err
	}
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	put := func(n string) error {
		f, err := z.CreateHeader(&zip.FileHeader{Name: n, Method: zip.Deflate, Modified: time.Now()})
		if err == nil {
			_, err = f.Write(g[n])
		}
		return err
	}
	if err := put("index.html"); err != nil {
		return "", err
	}
	for n := range g {
		if n != "index.html" {
			if err := put(n); err != nil {
				return "", err
			}
		}
	}
	if err := z.Close(); err != nil {
		return "", err
	}
	dir := filepath.Join(homeDir, "Finished games")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", err
	}
	out := filepath.Join(dir, id+" web.zip")
	if err := writeFile(out, b.Bytes()); err != nil {
		return "", fmt.Errorf("Windows wouldn't let me write %s. Close whatever has it open first", filepath.Base(out))
	}
	return out, nil
}

// webTry shows a web version in this PC's own browser, from a small server that only this PC can reach.
type webTry struct {
	mu   sync.Mutex
	l    net.Listener
	key  string
	game map[string][]byte
}

var trying webTry

func (t *webTry) open(id string, models []string) (string, error) {
	g, err := webGame(id, models)
	if err != nil {
		return "", err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.game, t.key = g, randomKey()
	if t.l == nil {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return "", errors.New("couldn't start the test page")
		}
		t.l = l
		go http.Serve(l, t)
	}
	return "http://" + t.l.Addr().String() + "/" + t.key + "/", nil
}
func (t *webTry) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	t.mu.Lock()
	g, k, at := t.game, t.key, t.l.Addr().String()
	t.mu.Unlock()
	n, ok := strings.CutPrefix(r.URL.Path, "/"+k+"/")
	if r.Host != at || !ok || r.Method != "GET" {
		http.NotFound(w, r)
		return
	}
	if n == "" {
		n = "index.html"
	}
	b, ok := g[n]
	if !ok {
		http.NotFound(w, r)
		return
	}
	c := mime.TypeByExtension(path.Ext(n))
	if s, ok := pages[n]; ok {
		c = s + "; charset=utf-8"
	} else if c == "" {
		c = "application/octet-stream"
	}
	w.Header().Set("Content-Type", c)
	w.Header().Set("Cache-Control", "no-store")
	w.Write(b)
}
func randomKey() string { b := make([]byte, 12); rand.Read(b); return hex.EncodeToString(b) }
