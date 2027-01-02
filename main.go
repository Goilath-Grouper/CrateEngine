package main

import (
	"archive/zip"
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed web
var webFS embed.FS

var (
	token   string
	myHost  string
	quit    = make(chan bool, 4)
	clients atomic.Int64
	lastBye atomic.Int64
	events  hub
)

type M = map[string]any

// hub passes news to the open window.
type hub struct {
	mu sync.Mutex
	l  map[chan string]bool
}

func (h *hub) join() chan string {
	c := make(chan string, 32)
	h.mu.Lock()
	if h.l == nil {
		h.l = map[chan string]bool{}
	}
	h.l[c] = true
	h.mu.Unlock()
	return c
}
func (h *hub) leave(c chan string) { h.mu.Lock(); delete(h.l, c); h.mu.Unlock() }
func (h *hub) send(kind string, v any) int {
	b, _ := json.Marshal(v)
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.l {
		select {
		case c <- "event: " + kind + "\ndata: " + string(b) + "\n\n":
		default:
		}
	}
	return len(h.l)
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--version" {
		fmt.Println(version)
		return
	}
	if z := myGame(); z != nil {
		runGame(z)
		return
	}
	initDirs()
	set = loadSettings()
	for _, a := range os.Args[1:] {
		if a == "--mcp" {
			runMCP(os.Stdin, os.Stdout)
			return
		}
	}
	if len(os.Args) == 3 && os.Args[1] == "--export" { // for tests and scripts
		p, err := exportGame(os.Args[2], nil)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Println(p)
		return
	}
	tidyFolders()
	holdName("CrateEngineOpen") // so the installer can tell when the window has closed
	go tidy()
	var l net.Listener
	var err error
	if l, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
		fatal("Crate Engine couldn't start: " + err.Error())
	}
	b := make([]byte, 16)
	rand.Read(b)
	token = hex.EncodeToString(b)
	myHost = l.Addr().String()
	lastBye.Store(time.Now().Add(60 * time.Second).UnixNano())
	go http.Serve(l, guard(myHost, routes()))
	go upd.background()
	addr := "http://" + myHost + "/?k=" + token
	live := filepath.Join(dataDir, "live.json") // how the chat tools find the open window
	writeJSON(live, M{"host": myHost, "key": token})
	done := func() {
		var x struct{ Key string }
		if b, err := os.ReadFile(live); err == nil && json.Unmarshal(b, &x) == nil && x.Key == token {
			os.Remove(live)
		}
		if upd.get().Phase == "ready" { // put the update in on the way out
			upd.install(false)
		}
	}
	if f := os.Getenv("CRATE_URLFILE"); f != "" { // for tests
		os.WriteFile(f, []byte(addr), 0600)
		waitClients(20 * time.Second)
		done()
		return
	}
	if runWindow("Crate Engine", addr, dataDir, true, func() { events.send("closing", nil); time.Sleep(700 * time.Millisecond) }) {
		done()
		return
	}
	edgeOrNothing(addr)
	waitClients(12 * time.Second)
	done()
}

// waitClients keeps going until every window has been closed for a while.
func waitClients(grace time.Duration) {
	for {
		select {
		case <-quit:
			return
		case <-time.After(time.Second):
		}
		if clients.Load() == 0 && time.Now().UnixNano()-lastBye.Load() > int64(grace) {
			return
		}
	}
}

// guard lets only this app's own window in.
func guard(host string, h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		api := strings.HasPrefix(r.URL.Path, "/api/")
		o := r.Header.Get("Origin")
		if r.Host != host || api && o != "" && o != "http://"+host || api && r.Header.Get("X-Key") != token && r.URL.Query().Get("k") != token {
			http.Error(w, "no", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		h.ServeHTTP(w, r)
	})
}
func reply(w http.ResponseWriter, v any, err error) {
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		w.WriteHeader(400)
		v = M{"error": err.Error()}
	}
	e := json.NewEncoder(w)
	e.SetEscapeHTML(false)
	e.Encode(v)
}
func body(r *http.Request, v any) error {
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, maxProject)).Decode(v)
}

var pages = map[string]string{"index.html": "text/html", "editor.js": "text/javascript", "editor.css": "text/css", "game.html": "text/html", "game.js": "text/javascript", "game.css": "text/css", "icon.png": "image/png", "licenses.txt": "text/plain"}

func servePage(w http.ResponseWriter, name string) {
	b, err := webFS.ReadFile("web/" + name)
	if err != nil {
		http.Error(w, "not here", 404)
		return
	}
	t := pages[name]
	if strings.HasPrefix(t, "text/") {
		t += "; charset=utf-8"
	}
	if name == "licenses.txt" {
		w.Header().Set("Access-Control-Allow-Origin", "*")
	}
	w.Header().Set("Content-Type", t)
	w.Write(b)
}
func serveLib(w http.ResponseWriter, r *http.Request) {
	b, err := webFS.ReadFile("web/lib/" + r.PathValue("f"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", "*") // the game preview is walled off from the editor, but may read these
	w.Header().Set("Content-Type", map[string]string{".glb": "model/gltf-binary", ".webp": "image/webp"}[filepath.Ext(r.PathValue("f"))])
	w.Write(b)
}

func routes() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) { servePage(w, "index.html") })
	for f := range pages {
		m.HandleFunc("GET /"+f, func(w http.ResponseWriter, r *http.Request) { servePage(w, f) })
	}
	m.HandleFunc("GET /lib/{f}", serveLib)
	get := func(p string, f func(r *http.Request) (any, error)) {
		m.HandleFunc("GET /api/"+p, func(w http.ResponseWriter, r *http.Request) { v, err := f(r); reply(w, v, err) })
	}
	type req struct {
		ID, Name, What, Data, Text, System, Asset, Objects string
		Icon, Models                                       []string
		Win, Web                                           bool
		Project, Schema                                    json.RawMessage
	}
	post := func(p string, f func(r *http.Request, q req) (any, error)) {
		m.HandleFunc("POST /api/"+p, func(w http.ResponseWriter, r *http.Request) {
			var q req
			if err := body(r, &q); err != nil && !errors.Is(err, io.EOF) {
				reply(w, nil, errors.New("that was too big or didn't arrive in one piece"))
				return
			}
			v, err := f(r, q)
			if v == nil {
				v = M{"ok": true}
			}
			reply(w, v, err)
		})
	}
	get("start", func(*http.Request) (any, error) {
		return M{"version": version, "folder": homeDir, "settings": settings(), "code": claudeCodeLine()}, nil
	})
	get("projects", func(*http.Request) (any, error) { return listProjects(), nil })
	m.HandleFunc("GET /api/project", func(w http.ResponseWriter, r *http.Request) {
		b, err := readProject(r.URL.Query().Get("id"))
		if err != nil {
			reply(w, nil, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	m.HandleFunc("GET /api/thumb", func(w http.ResponseWriter, r *http.Request) {
		if id := r.URL.Query().Get("id"); okName(id) {
			http.ServeFile(w, r, filepath.Join(projDir(), id, "thumb.jpg"))
		}
	})
	post("project/new", func(_ *http.Request, q req) (any, error) {
		id, err := newProject(q.Name, q.Project)
		return M{"id": id}, err
	})
	post("project/save", func(_ *http.Request, q req) (any, error) { return nil, saveProject(q.ID, q.Project) })
	get("versions", func(r *http.Request) (any, error) { return listVersions(r.URL.Query().Get("id")) })
	m.HandleFunc("GET /api/version", func(w http.ResponseWriter, r *http.Request) {
		b, err := getVersion(r.URL.Query().Get("id"), r.URL.Query().Get("v"))
		if err != nil {
			reply(w, nil, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	post("version/keep", func(_ *http.Request, q req) (any, error) { // the game as it is now
		b, err := readProject(q.ID)
		if err != nil {
			return nil, err
		}
		if q.What != "named" && q.What != "ai" && q.What != "back" {
			return nil, errors.New("unknown kind of version")
		}
		return keepVersion(q.ID, b, time.Now(), q.What, q.Name)
	})
	post("version/delete", func(_ *http.Request, q req) (any, error) { return nil, dropVersion(q.ID, q.Name) })
	post("project/thumb", func(_ *http.Request, q req) (any, error) { return nil, saveThumb(q.ID, q.Data) })
	post("project/delete", func(_ *http.Request, q req) (any, error) { return nil, deleteProject(q.ID) })
	post("project/share", func(_ *http.Request, q req) (any, error) {
		if !okName(q.ID) {
			return nil, errGone
		}
		d, err := outDir(q.ID, outCrate)
		if err != nil {
			return nil, err
		}
		p := filepath.Join(d, q.ID+".crate")
		f, err := os.Create(p)
		if err != nil {
			return nil, errors.New("Windows wouldn't let me write that file")
		}
		err = packProject(f, q.ID, "thumb.jpg")
		if e := f.Close(); err == nil {
			err = e
		}
		if err == nil {
			showFile(p)
		}
		return M{"path": p}, err
	})
	m.HandleFunc("POST /api/project/import", func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, 1<<30))
		if err != nil {
			reply(w, nil, errors.New("that file is too big"))
			return
		}
		id, err := unpackProject(b, strings.TrimSuffix(r.URL.Query().Get("name"), ".crate"))
		reply(w, M{"id": id}, err)
	})
	get("files", func(r *http.Request) (any, error) { return listFiles(r.URL.Query().Get("id")), nil })
	m.HandleFunc("GET /api/file", func(w http.ResponseWriter, r *http.Request) {
		p, err := filePath(r.URL.Query().Get("id"), r.URL.Query().Get("name"))
		if err != nil {
			reply(w, nil, err)
			return
		}
		http.ServeFile(w, r, p)
	})
	m.HandleFunc("POST /api/file", func(w http.ResponseWriter, r *http.Request) {
		b, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, 300<<20))
		if err != nil {
			reply(w, nil, errors.New("that file is bigger than 300 MB"))
			return
		}
		n, err := addFile(r.URL.Query().Get("id"), r.URL.Query().Get("name"), b)
		reply(w, M{"name": n}, err)
	})
	get("shop", func(*http.Request) (any, error) { return shopItems(), nil })
	m.HandleFunc("GET /api/shop/thumb", func(w http.ResponseWriter, r *http.Request) {
		if id := r.URL.Query().Get("id"); okName(id) {
			http.ServeFile(w, r, filepath.Join(shopDir(), id, "thumb.png"))
		}
	})
	post("shop/take", func(_ *http.Request, q req) (any, error) {
		n, err := takeFromShop(q.ID, q.Asset)
		return M{"name": n}, err
	})
	bridgeRoutes(m, get)
	boardRoutes(m)
	post("shop/open", func(*http.Request, req) (any, error) {
		u, err := openShop()
		if err != nil && err.Error() == "" {
			return M{"url": ""}, nil
		}
		return M{"url": u}, err
	})
	post("shop/find", func(*http.Request, req) (any, error) {
		p := pickFile("Find Body Shop", "Programs", "*.exe")
		if p == "" {
			return M{"ok": false}, nil
		}
		if !isShop(p) {
			return nil, errors.New("that isn't Body Shop, or it's a very old version. Update Body Shop first")
		}
		return M{"ok": true}, edit(func(s *Settings) { s.ShopExe = p })
	})
	post("piece/save", func(_ *http.Request, q req) (any, error) {
		return nil, savePiece(q.ID, q.Name, []byte(q.Objects), []byte(q.Data))
	})
	post("piece/take", func(_ *http.Request, q req) (any, error) {
		b, err := takePiece(q.ID, q.Name)
		s, _ := os.ReadFile(filepath.Join(pieceDir(q.Name), "sounds.json"))
		if !okName(q.Name) || !json.Valid(s) {
			s = []byte("[]")
		}
		return M{"objects": b, "sounds": json.RawMessage(s)}, err
	})
	post("piece/delete", func(_ *http.Request, q req) (any, error) {
		if okName(q.Name) {
			d := filepath.Join(homeDir, "Deleted games", "Pieces")
			os.MkdirAll(d, 0755)
			os.Rename(pieceDir(q.Name), filepath.Join(d, q.Name+" "+time.Now().Format("2006-01-02 150405")))
		}
		return nil, nil
	})
	post("export", func(_ *http.Request, q req) (any, error) {
		p, err := exportGame(q.ID, q.Icon)
		if err != nil {
			return nil, err
		}
		s, _ := os.Stat(p)
		showFile(p)
		return M{"path": p, "size": s.Size()}, nil
	})
	post("export/web", func(_ *http.Request, q req) (any, error) {
		p, err := exportWeb(q.ID, q.Models)
		if err != nil {
			return nil, err
		}
		s, _ := os.Stat(p)
		showFile(p)
		return M{"path": p, "size": s.Size()}, nil
	})
	post("export/try", func(_ *http.Request, q req) (any, error) {
		u, err := trying.open(q.ID, q.Models)
		if err == nil {
			openURL(u)
		}
		return M{"url": u}, err
	})
	get("itch", func(*http.Request) (any, error) { return itch.get(), nil })
	post("itch/login", func(*http.Request, req) (any, error) { return nil, itch.login() })
	post("itch/logout", func(*http.Request, req) (any, error) { return nil, itch.logout() })
	post("itch/stop", func(*http.Request, req) (any, error) { itch.stop(); return nil, nil })
	post("itch/send", func(_ *http.Request, q req) (any, error) {
		return nil, itch.send(q.ID, q.Data, q.What, q.Win, q.Web, q.Models, q.Icon)
	})
	post("open", func(_ *http.Request, q req) (any, error) {
		switch q.What {
		case "itch/join":
			openURL("https://itch.io/register")
		case "itch/new":
			openURL("https://itch.io/game/new")
		case "itch":
			p := itchPage(q.Data)
			if p == "" {
				return nil, errors.New("that isn't an itch.io page")
			}
			openURL(itchAddress(p))
		case "lmstudio":
			openURL("https://lmstudio.ai/download")
		case "folder":
			openFolder(homeDir)
		case "game":
			if okName(q.ID) {
				openFolder(filepath.Join(projDir(), q.ID))
			}
		case "shots", "sounds", "outputs":
			if !okName(q.ID) {
				return nil, errGone
			}
			d := filepath.Join(outRoot(), q.ID)
			if q.What == "shots" {
				d = filepath.Join(d, outShots)
			}
			if q.What == "sounds" {
				d = filepath.Join(d, outSounds)
			}
			os.MkdirAll(d, 0755)
			openFolder(d)
		case "repo":
			openURL("https://github.com/" + repo)
		}
		return nil, nil
	})
	post("window", func(_ *http.Request, q req) (any, error) {
		if q.What == "full" {
			windowFull()
		} else if q.What == "title" {
			windowTitle(q.Text)
		}
		return nil, nil
	})
	m.HandleFunc("GET /api/live", func(w http.ResponseWriter, r *http.Request) { // stays open while the window is
		clients.Add(1)
		c := events.join()
		defer func() { events.leave(c); lastBye.Store(time.Now().UnixNano()); clients.Add(-1) }()
		w.Header().Set("Content-Type", "text/event-stream")
		f := w.(http.Flusher)
		fmt.Fprint(w, ": hi\n\n")
		f.Flush()
		for {
			select {
			case <-r.Context().Done():
				return
			case s := <-c:
				fmt.Fprint(w, s)
			case <-time.After(5 * time.Second):
				fmt.Fprint(w, ": hi\n\n")
			}
			f.Flush()
		}
	})
	get("status", func(r *http.Request) (any, error) {
		l := LM{settings()}.status(r.Context())
		if l.Up && !l.Auth {
			setup.forget(false)
		}
		return M{"update": upd.get(), "github": gh.get(), "lm": l, "setup": setup.get(), "chat": chatLinked(), "claude": claudeLinked(), "windows": clients.Load()}, nil
	})
	post("ask", func(r *http.Request, q req) (any, error) {
		l := LM{settings()}
		id, err := l.ready(r.Context(), func(s string) { events.send("step", s) })
		if err != nil {
			return M{}, err
		}
		events.send("step", "Thinking it through")
		var sc map[string]any
		if json.Unmarshal(q.Schema, &sc) != nil {
			return nil, errors.New("bad schema")
		}
		return l.ask(r.Context(), id, q.System, q.Text, "changes", sc)
	})
	post("lm/setup", func(_ *http.Request, q req) (any, error) {
		o, size, err := wanted(q.What, q.Data)
		if err != nil {
			return M{}, err
		}
		setup.start(LM{settings()}, o, size)
		return setup.get(), nil
	})
	get("lm/models", func(r *http.Request) (any, error) {
		l := LM{settings()}
		gpu, ram := l.here()
		return picks(l.status(r.Context()), gpu, ram), nil
	})
	post("lm/check", func(r *http.Request, _ req) (any, error) {
		c := LM{settings()}.check(r.Context())
		if c.OK {
			setup.forget(true)
		}
		return c, nil
	})
	post("lm/stop", func(*http.Request, req) (any, error) {
		setup.mu.Lock()
		if setup.cancel != nil {
			setup.cancel()
		}
		setup.mu.Unlock()
		return nil, nil
	})
	post("lm/chat", func(*http.Request, req) (any, error) { return nil, linkChat() })
	post("claude", func(*http.Request, req) (any, error) { return nil, linkClaude() })
	m.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			LMURL   *string  `json:"lm_url"`
			LMToken *string  `json:"lm_token"`
			Model   *string  `json:"model"`
			Quality *string  `json:"quality"`
			Volume  *float64 `json:"volume"`
			Auto    *bool    `json:"auto_update"`
			ShopTab *bool    `json:"shop_tab"`
			UI      *string  `json:"ui"`
		}
		if err := body(r, &q); err != nil {
			reply(w, nil, err)
			return
		}
		if q.LMURL != nil {
			u, err := url.Parse(strings.TrimSpace(*q.LMURL))
			if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				reply(w, nil, errors.New("that address should look like http://localhost:1234"))
				return
			}
			*q.LMURL = u.Scheme + "://" + u.Host
		}
		err := edit(func(s *Settings) {
			if q.LMURL != nil {
				s.LMURL = *q.LMURL
			}
			if q.LMToken != nil {
				s.LMToken = cleanToken(*q.LMToken)
			}
			if q.Model != nil {
				s.Model = *q.Model
			}
			if q.Quality != nil {
				s.Quality = *q.Quality
			}
			if q.Volume != nil {
				s.Volume = min(1, max(0, *q.Volume))
			}
			if q.Auto != nil {
				s.NoUpdate = !*q.Auto
			}
			if q.ShopTab != nil {
				s.ShopTab = *q.ShopTab
			}
			if q.UI != nil && len(*q.UI) < 20000 {
				s.UI = *q.UI
			}
		})
		if q.LMURL != nil || q.LMToken != nil {
			setup.forget(true)
		}
		reply(w, settings(), err)
	})
	remoteRoutes(m)
	githubRoutes(m)
	post("update/check", func(*http.Request, req) (any, error) { upd.check(true); return upd.get(), nil })
	post("update/restart", func(*http.Request, req) (any, error) {
		err := upd.restart()
		if err == nil {
			go func() { time.Sleep(700 * time.Millisecond); windowClose() }()
		}
		return nil, err
	})
	return m
}

// ---- playing a finished game ----
func runGame(z *zip.Reader) {
	files := map[string]*zip.File{}
	for _, f := range z.File {
		files[f.Name] = f
	}
	read := func(n string) []byte {
		f := files[n]
		if f == nil {
			return nil
		}
		r, err := f.Open()
		if err != nil {
			return nil
		}
		defer r.Close()
		b, _ := io.ReadAll(r)
		return b
	}
	var p struct{ Name string }
	json.Unmarshal(read("game.json"), &p)
	name := fileName(p.Name, "Game")
	c, err := os.UserConfigDir()
	if err != nil {
		c = os.TempDir()
	}
	if d := os.Getenv("CRATE_HOME"); d != "" {
		c = d
	}
	dir := filepath.Join(c, "Crate Engine games", name)
	os.MkdirAll(dir, 0755)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fatal(name + " couldn't start: " + err.Error())
	}
	host := l.Addr().String()
	b := make([]byte, 12)
	rand.Read(b)
	key := hex.EncodeToString(b)
	m := http.NewServeMux()
	base := "/" + key + "/"
	m.HandleFunc("GET "+base+"{$}", func(w http.ResponseWriter, r *http.Request) { servePage(w, "game.html") })
	for _, f := range []string{"game.js", "game.css", "licenses.txt"} {
		m.HandleFunc("GET "+base+f, func(w http.ResponseWriter, r *http.Request) { servePage(w, f) })
	}
	m.HandleFunc("GET "+base+"lib/{f}", serveLib)
	send := func(n string, t string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			k := n
			if f := r.PathValue("f"); f != "" {
				k += f
			}
			b := read(k)
			if b == nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", t)
			w.Write(b)
		}
	}
	m.HandleFunc("GET "+base+"game.json", send("game.json", "application/json"))
	m.HandleFunc("GET "+base+"cover.jpg", send("cover.jpg", "image/jpeg"))
	m.HandleFunc("GET "+base+"files/{f}", send("files/", "application/octet-stream"))
	save := filepath.Join(dir, "save.json")
	var mu sync.Mutex
	m.HandleFunc("GET "+base+"api/save", func(w http.ResponseWriter, r *http.Request) {
		lastBye.Store(time.Now().Add(24 * time.Hour).UnixNano())
		b, err := os.ReadFile(save)
		if err != nil || !json.Valid(b) {
			b = []byte("{}")
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	m.HandleFunc("POST "+base+"api/save", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		var q, all map[string]map[string]any
		b, _ := os.ReadFile(save)
		json.Unmarshal(b, &all)
		if all == nil {
			all = map[string]map[string]any{}
		}
		if json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&q) == nil {
			for k, v := range q {
				if all[k] == nil {
					all[k] = map[string]any{}
				}
				for a, x := range v {
					all[k][a] = x
				}
			}
			writeJSON(save, all)
		}
	})
	m.HandleFunc("POST "+base+"api/shot", func(w http.ResponseWriter, r *http.Request) {
		d, old := filepath.Join(documentsDir(), "Crate Engine games", name, outShots), filepath.Join(documentsDir(), name+" photos")
		if _, err := os.Stat(d); err != nil { // older games kept them loose in Documents
			os.MkdirAll(filepath.Dir(d), 0755)
			os.Rename(old, d)
		}
		v, err := saveShot(d, r)
		reply(w, v, err)
	})
	m.HandleFunc("POST "+base+"api/full", func(w http.ResponseWriter, r *http.Request) { windowFull() })
	m.HandleFunc("GET "+base+"api/screens", func(w http.ResponseWriter, r *http.Request) { json.NewEncoder(w).Encode(windowScreens()) })
	m.HandleFunc("POST "+base+"api/show", func(w http.ResponseWriter, r *http.Request) {
		var d Show
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<12)).Decode(&d) == nil && d.W >= 0 && d.H >= 0 && d.W <= 16384 && d.H <= 16384 {
			windowShow(d)
		}
	})
	m.HandleFunc("POST "+base+"api/quit", func(w http.ResponseWriter, r *http.Request) { windowClose(); quit <- true })
	go http.Serve(l, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); r.Host != host || o != "" && o != "http://"+host {
			http.Error(w, "no", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		m.ServeHTTP(w, r)
	}))
	addr := "http://" + host + base
	if f := os.Getenv("CRATE_URLFILE"); f != "" {
		os.WriteFile(f, []byte(addr), 0600)
		<-quit
		return
	}
	if runWindow(p.Name, addr, filepath.Join(dir), true, nil) {
		return
	}
	edgeOrNothing(addr)
	<-quit
}

var _ = context.Background

// Show is how a finished game wants its window. Screens is what there is to choose from.
type Show struct {
	Full    bool `json:"full"`
	Monitor int  `json:"monitor"` // 1 is the main one, 0 leaves it where it is
	W       int  `json:"w"`
	H       int  `json:"h"`
}
type Screen struct {
	W    int  `json:"w"`
	H    int  `json:"h"`
	Main bool `json:"main"`
}
type Screens struct {
	Can  bool     `json:"can"`
	Full bool     `json:"full"`
	List []Screen `json:"list"`
}
