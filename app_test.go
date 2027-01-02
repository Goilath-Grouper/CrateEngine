package main

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"testing"
	"time"
)

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		w    bool
	}{{"1.3.1", "1.3.0", true}, {"1.10.0", "1.9.9", true}, {"1.3.0", "1.3.0", false}, {"1.2.9", "1.3.0", false}, {"1.4", "1.3.0", false}, {"../x", "1.0.0", false}} {
		if newer(c.a, c.b) != c.w {
			t.Fatal(c)
		}
	}
}
func TestNames(t *testing.T) {
	for in, want := range map[string]string{"My game": "My game", `a/b\c:d*"?<>|`: "a b c d", "...": "Game", "CON": "My CON", "con.txt": "My con.txt", "  Café 2 ": "Café 2", "../../x": "x", "": "Game"} {
		if g := fileName(in, "Game"); g != want {
			t.Errorf("%q gave %q, wanted %q", in, g, want)
		}
	}
	for _, bad := range []string{"", ".", "..", "../x", `a\b`, "a/b", "c:", "x."} {
		if okName(bad) {
			t.Errorf("%q should be refused", bad)
		}
	}
}
func TestGames(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	os.MkdirAll(projDir(), 0755)
	g := json.RawMessage(`{"name":"Fast & loud","scenes":[{"objects":[{"kind":"model","model":"assets/a b.glb"}]}]}`)
	id, err := newProject("Fast & loud", g)
	if err != nil || id != "Fast loud" {
		t.Fatal(id, err)
	}
	if id2, _ := newProject("Fast & loud", g); id2 != "Fast loud 2" {
		t.Fatal(id2)
	}
	if saveProject(id, json.RawMessage(`{"oops"`)) == nil || saveProject("../x", g) == nil {
		t.Fatal("saved something broken")
	}
	glb := append([]byte("glTF"), make([]byte, 60)...)
	if n, err := addFile(id, "a b.glb", glb); err != nil || n != "a b.glb" {
		t.Fatal(n, err)
	}
	if n, _ := addFile(id, "a b.glb", append(glb, 1)); n != "a b 2.glb" {
		t.Fatal("wrote over another file:", n)
	}
	for _, bad := range []string{"x.exe", "../x.js", "x.glb.bat"} {
		if _, err := addFile(id, bad, glb); err == nil {
			t.Fatal("took", bad)
		}
	}
	var b bytes.Buffer
	if err := packProject(&b, id, "thumb.jpg"); err != nil {
		t.Fatal(err)
	}
	id3, err := unpackProject(b.Bytes(), "x")
	if err != nil || id3 != "Fast loud 3" {
		t.Fatal(id3, err)
	}
	if l := listFiles(id3); len(l) != 1 || l[0] != "a b.glb" { // the unused file stays behind
		t.Fatal(l)
	}
	var e bytes.Buffer // a file that tries to land outside its folder
	z := zip.NewWriter(&e)
	for n, x := range map[string]string{"game.json": `{"name":"Evil"}`, "files/../../../evil.glb": "glTF", `files/..\evil.glb`: "glTF", "files/run.exe": "MZ"} {
		w, _ := z.Create(n)
		w.Write([]byte(x))
	}
	z.Close()
	id4, err := unpackProject(e.Bytes(), "x")
	if err != nil || len(listFiles(id4)) != 0 {
		t.Fatal(err, listFiles(id4))
	}
	if m, _ := filepath.Glob(filepath.Join(homeDir, "*.glb")); m != nil {
		t.Fatal(m)
	}
	if err := deleteProject(id); err != nil {
		t.Fatal(err)
	}
	if _, err := readProject(id); err == nil {
		t.Fatal("still there")
	}
}
func TestGuard(t *testing.T) {
	token = "k1"
	s := guard("127.0.0.1:5", routes())
	try := func(path, host, origin, key string) int {
		r := httptest.NewRequest("GET", path, nil)
		r.Host = host
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Key", key)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		return w.Code
	}
	homeDir = t.TempDir()
	for i, c := range []struct {
		p, h, o, k string
		w          int
	}{{"/api/projects", "127.0.0.1:5", "", "k1", 200}, {"/api/projects", "127.0.0.1:5", "", "", 403}, {"/api/projects", "evil.com", "", "k1", 403}, {"/api/projects", "127.0.0.1:5", "null", "k1", 403}, {"/lib/cone.glb", "127.0.0.1:5", "null", "", 200}, {"/lib/..%2fgame.js", "127.0.0.1:5", "", "", 404}} {
		if g := try(c.p, c.h, c.o, c.k); g != c.w {
			t.Errorf("%d: got %d", i, g)
		}
	}
}

// Runs the real app against a stand-in GitHub, with a stand-in installer that writes down how it was started.
func TestUpdateForReal(t *testing.T) {
	dir := t.TempDir()
	exe, setup, said := filepath.Join(dir, "CrateEngine.exe"), filepath.Join(dir, "setup.exe"), filepath.Join(dir, "said.txt")
	run := func(a ...string) {
		if o, err := exec.Command("go", a...).CombinedOutput(); err != nil {
			t.Fatal(string(o))
		}
	}
	src := filepath.Join(dir, "fake.go")
	os.WriteFile(src, []byte("package main\nimport (\"os\";\"strings\")\nfunc main() { os.WriteFile(os.Getenv(\"SAID\"), []byte(strings.Join(os.Args[1:], \" \")), 0644) }"), 0644)
	run("build", "-ldflags", "-X main.version=0.0.1", "-o", exe, ".")
	run("build", "-o", setup, src)
	next, _ := os.ReadFile(setup)
	good := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/latest/download/latest.json":
			h := strings.Repeat("0", 64)
			if good {
				h = fmt.Sprintf("%x", sha256.Sum256(next))
			}
			json.NewEncoder(w).Encode(release{Version: "9.9.9", SHA256: h, Size: int64(len(next)), Notes: "New things"})
		case "/download/v9.9.9/" + setupName:
			w.Write(next)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	for _, how := range []string{"close", "restart"} {
		good = false
		os.Remove(said)
		uf := filepath.Join(dir, "url")
		os.Remove(uf)
		c := exec.Command(exe)
		c.Env = append(os.Environ(), "CRATE_HOME="+filepath.Join(dir, "home"), "CRATE_FEED="+srv.URL, "CRATE_URLFILE="+uf, "SAID="+said)
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		ended := make(chan bool)
		go func() { c.Wait(); close(ended) }()
		var u *url.URL
		for i := 0; i < 100 && u == nil; i++ {
			if b, err := os.ReadFile(uf); err == nil && len(b) > 0 {
				u, _ = url.Parse(string(b))
			}
			time.Sleep(100 * time.Millisecond)
		}
		if u == nil {
			t.Fatal("didn't start")
		}
		call := func(m, p string) (s struct{ Update UpdateState }) {
			q, _ := http.NewRequest(m, "http://"+u.Host+"/api/"+p, strings.NewReader("{}"))
			q.Header.Set("X-Key", u.Query().Get("k"))
			if r, err := http.DefaultClient.Do(q); err == nil {
				json.NewDecoder(r.Body).Decode(&s)
				r.Body.Close()
			}
			return
		}
		wait := func(f func(UpdateState) bool) UpdateState {
			var s UpdateState
			for i := 0; i < 300; i++ {
				if s = call("GET", "status").Update; f(s) {
					return s
				}
				time.Sleep(200 * time.Millisecond)
			}
			t.Fatalf("stuck at %+v", s)
			return s
		}
		if s := wait(func(s UpdateState) bool { return s.Phase == "" && s.Err != "" }); !strings.Contains(s.Err, "match") { // found by itself, and thrown away
			t.Fatal(s.Err)
		}
		if _, err := os.Stat(filepath.Join(dir, "home", "data", "Updates", setupName)); err == nil {
			t.Fatal("left a bad download behind")
		}
		good = true
		call("POST", "update/check")
		if s := wait(func(s UpdateState) bool { return s.Phase == "ready" }); s.Notes != "New things" {
			t.Fatal(s)
		}
		want := "/S /UPDATE=1"
		if how == "restart" {
			call("POST", "update/restart")
			want += " /RELAUNCH=1"
		} else { // open a window, then close it
			q, _ := http.NewRequest("GET", "http://"+u.Host+"/api/live?k="+u.Query().Get("k"), nil)
			r, err := http.DefaultClient.Do(q)
			if err != nil {
				t.Fatal(err)
			}
			time.Sleep(500 * time.Millisecond)
			r.Body.Close()
		}
		select {
		case <-ended:
		case <-time.After(60 * time.Second):
			t.Fatal("didn't close")
		}
		time.Sleep(time.Second)
		if b, _ := os.ReadFile(said); string(b) != want {
			t.Fatalf("%s: the installer was started with %q", how, b)
		}
	}
}

func TestPieces(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	os.MkdirAll(projDir(), 0755)
	a, _ := newProject("One", json.RawMessage(`{"name":"One","scenes":[{"objects":[]}]}`))
	b, _ := newProject("Two", json.RawMessage(`{"name":"Two","scenes":[{"objects":[]}]}`))
	glb := append([]byte("glTF"), make([]byte, 60)...)
	addFile(a, "car.glb", glb)
	addFile(b, "car.glb", append(glb, 7)) // another model with the same name
	if err := savePiece(a, "Pit: crew", []byte(`[{"kind":"model","model":"assets/car.glb"},{"kind":"model","model":"assets/../../x.glb"}]`), nil); err != nil {
		t.Fatal(err)
	}
	l := listPieces()
	if len(l) != 1 {
		t.Fatal(l)
	}
	o, err := takePiece(b, l[0])
	if err != nil || !strings.Contains(string(o), "assets/car 2.glb") {
		t.Fatal(string(o), err)
	}
	for _, bad := range []string{"../One", "", "nope"} {
		if _, err := takePiece(b, bad); err == nil {
			t.Fatal("took", bad)
		}
	}
}

func TestShots(t *testing.T) {
	d := t.TempDir()
	r := httptest.NewRequest("POST", "/x?name=../../Snow+Pass.png", strings.NewReader("\x89PNG"))
	if _, err := saveShot(d, r); err != nil {
		t.Fatal(err)
	}
	if m, _ := filepath.Glob(filepath.Join(d, "*.png")); len(m) != 1 {
		t.Fatal("not in its folder", m)
	}
	if _, err := saveShot(d, httptest.NewRequest("POST", "/x?name=a.exe", strings.NewReader("MZ"))); err == nil {
		t.Fatal("saved a program")
	}
}

func TestShopFile(t *testing.T) {
	p := filepath.Join(t.TempDir(), "BodyShop.exe")
	os.WriteFile(p, append(make([]byte, 1<<20-7), []byte("BODYSHOP_URLFILE and more")...), 0644) // the mark sits across two reads
	if !isShop(p) {
		t.Fatal("missed it")
	}
	os.WriteFile(p, make([]byte, 3<<20), 0644)
	if isShop(p) || isShop("") || isShop(p+"x") {
		t.Fatal("took something else")
	}
}

func TestModels(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	var jobs []map[string]any
	token, keys := "good", []string{"qwen4-35b-a3b-uncensored"}
	mux := http.NewServeMux()
	guard := func(f http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer "+token {
				http.Error(w, `{"error":"no"}`, 401)
				return
			}
			f(w, r)
		}
	}
	mux.HandleFunc("GET /v1/models", guard(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, `{"data":[]}`) }))
	mux.HandleFunc("GET /api/v1/models", guard(func(w http.ResponseWriter, r *http.Request) {
		l := []any{}
		for _, k := range keys {
			l = append(l, M{"type": "llm", "key": k, "display_name": k, "loaded_instances": []any{M{"id": k}}})
		}
		json.NewEncoder(w).Encode(M{"models": l})
	}))
	mux.HandleFunc("POST /api/v1/models/download", guard(func(w http.ResponseWriter, r *http.Request) {
		var q map[string]any
		json.NewDecoder(r.Body).Decode(&q)
		jobs = append(jobs, q)
		keys = append(keys, "huihui-ai_qwen3-14b-abliterated")
		io.WriteString(w, `{"status":"completed","job_id":"a"}`)
	}))
	mux.HandleFunc("POST /v1/chat/completions", guard(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, `{"choices":[{"message":{"content":"ready"}}]}`)
	}))
	s := httptest.NewServer(mux)
	defer s.Close()
	l := func(tok string) LM { return LM{Settings{LMURL: s.URL, LMToken: tok}} }
	if c := l("").check(context.Background()); c.OK || !strings.Contains(c.Steps[1].Text, "wants an API token") {
		t.Fatal(c)
	}
	if c := l("bad").check(context.Background()); c.OK || !strings.Contains(c.Steps[1].Text, "didn't accept") {
		t.Fatal(c)
	}
	if c := l("good").check(context.Background()); !c.OK || len(c.Steps) != 3 {
		t.Fatal(c)
	}
	if c := (LM{Settings{LMURL: "http://127.0.0.1:9"}}).check(context.Background()); c.OK || !strings.Contains(c.Steps[0].Text, "isn't listening") {
		t.Fatal(c)
	}
	if cleanToken(" \"Bearer sk-lm-abc:1 23\"\n") != "sk-lm-abc:123" {
		t.Fatal("token not cleaned")
	}
	o, q, err := wanted("https://huggingface.co/bartowski/huihui-ai_Qwen3-14B-abliterated-GGUF", "Q5_K_M")
	if err != nil || q != "Q5_K_M" {
		t.Fatal(o, q, err)
	}
	var su Setup
	su.start(l(""), o, q) // a token that is missing, then put right
	wait := func() {
		for i := 0; i < 100 && su.get().Busy; i++ {
			time.Sleep(50 * time.Millisecond)
		}
	}
	wait()
	if su.get().Err == "" {
		t.Fatal("should have failed")
	}
	su.forget(false)
	if su.get().Err != "" {
		t.Fatal("the old error stayed")
	}
	su.start(l("good"), o, q)
	wait()
	if x := su.get(); x.Err != "" || !x.Done || len(jobs) != 1 || jobs[0]["quantization"] != "Q5_K_M" || settings().Model != "huihui-ai_qwen3-14b-abliterated" {
		t.Fatal(x, jobs, settings().Model)
	}
	for _, c := range []struct {
		in, id, q string
		ok        bool
	}{{"qwen/qwen3.5-9b", "qwen/qwen3.5-9b", "", true}, {"https://huggingface.co/a/Some-Model-GGUF/blob/main/x.gguf?download=true", "https://huggingface.co/a/Some-Model-GGUF", "Q4_K_M", true}, {"foo/bar", "foo/bar", "", true}, {"https://evil.example/a/b", "", "", false}, {"rm -rf", "", "", false}} {
		o, q, err := wanted(c.in, "")
		if (err == nil) != c.ok || c.ok && (o.ID != c.id || q != c.q) {
			t.Fatal(c, o, q, err)
		}
	}
	for _, c := range []struct {
		gpu, ram float64
		name     string
	}{{17.1, 34, "gpt-oss 20B"}, {25.7, 64, "Qwen 3.8 27B"}, {12.8, 32, "Gemma 4 12B"}, {8.6, 16, "Qwen 3.5 9B"}, {0, 16, "Qwen 3.5 4B"}, {0, 0, "Qwen 3.5 9B"}} {
		if b := bestOffer(c.gpu, c.ram); b.Name != c.name {
			t.Fatal(c, b.Name)
		}
	}
	p := picks(LMStatus{Models: []Model{{Key: "qwen/qwen3-14b"}, {Key: "huihui-ai_qwen3-14b-abliterated"}}, Use: "qwen/qwen3-14b"}, 17.1, 34)
	for _, x := range p.List {
		if x.match == "qwen3-14b" && (!x.Use || x.Have != "qwen/qwen3-14b") || x.match == "qwen3-14b-abliterated" && (x.Use || x.Have == "") {
			t.Fatal(x)
		}
	}
}

func TestWeb(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	id, err := newProject("Café & </script> cars", []byte(`{"name":"Café & </script> cars","uid":"u1","scenes":[{"objects":[{"model":"assets/My Car É.glb"},{"model":"lib/muscle.glb"}]}]}`))
	if err != nil {
		t.Fatal(err)
	}
	d := filepath.Join(projDir(), id, "files")
	os.MkdirAll(d, 0755)
	os.WriteFile(filepath.Join(d, "My Car É.glb"), []byte("model"), 0644)
	os.WriteFile(filepath.Join(d, "unused.png"), []byte("x"), 0644)
	p, err := exportWeb(id, []string{"lib/muscle.glb", "lib/../index.html", "lib/nothere.glb"})
	if err != nil {
		t.Fatal(err)
	}
	z, err := zip.OpenReader(p)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	got := map[string]string{}
	for _, f := range z.File {
		r, _ := f.Open()
		b, _ := io.ReadAll(r)
		got[f.Name] = string(b)
	}
	if len(got) != 7 || got["files/1.glb"] != "model" || got["lib/muscle.glb"] == "" || got["game.js"] == "" || z.File[0].Name != "index.html" {
		t.Fatal(len(got))
	}
	i := got["index.html"]
	if !strings.Contains(i, `"assets/My Car É.glb":"files/1.glb"`) || strings.Count(i, "</script>") != 2 || !strings.Contains(i, "&lt;/script&gt;") {
		t.Fatal(i)
	}
	u, err := trying.open(id, nil)
	if err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]int{"": 200, "game.js": 200, "files/1.glb": 200, "nope": 404, "../../": 404} {
		r, err := http.Get(u + path)
		if err != nil || r.StatusCode != want {
			t.Fatal(path, r.StatusCode, err)
		}
	}
	if r, _ := http.Get(u[:strings.Index(u[8:], "/")+9]); r.StatusCode != 404 {
		t.Fatal("it opened without the key")
	}
}
func TestItch(t *testing.T) {
	for in, want := range map[string]string{"https://Dan.itch.io/My-Game": "dan/my-game", "dan.itch.io/x/?secret=1": "dan/x", "dan/x": "dan/x", "https://itch.io/x": "", "https://evil.example/dan.itch.io/x": "", "": "", "a b/c": "", "--help/x": "", "https://www.itch.io/x": ""} {
		if got := itchPage(in); got != want {
			t.Fatal(in, got)
		}
	}
	if !strings.Contains(itchWhy("itch.io API error (400): /wharf/builds: invalid game", "", "dan/x"), "https://dan.itch.io/x") || !strings.Contains(itchWhy("", "itch.io API error (401): invalid key", "dan/x"), "Sign out") {
		t.Fatal("the reasons are wrong")
	}
	if runtime.GOOS == "windows" { // the stand-in is a shell script. tools/wintest.py uses the real tool there
		return
	}
	homeDir, dataDir = t.TempDir(), t.TempDir()
	d := t.TempDir()
	tool, creds, said := filepath.Join(d, "butler"), filepath.Join(d, "creds"), filepath.Join(d, "said")
	os.WriteFile(tool, []byte("#!/bin/sh\nif [ \"$1\" = login ]; then echo key > "+creds+"; exit; fi\necho \"$@\" >> "+said+"\necho '{\"type\":\"progress\",\"progress\":0.5}'\nif [ -f "+d+"/fail ]; then echo '{\"type\":\"error\",\"message\":\"itch.io API error (400): invalid game\"}'; exit 1; fi\necho '{\"type\":\"log\",\"message\":\"Build is now processing\"}'\n"), 0755)
	t.Setenv("CRATE_BUTLER", tool)
	t.Setenv("CRATE_ITCH_CREDS", creds)
	id, _ := newProject("Racer", []byte(`{"name":"Racer","scenes":[]}`))
	var i Itch
	wait := func() ItchState {
		for n := 0; n < 200 && i.get().Busy; n++ {
			time.Sleep(50 * time.Millisecond)
		}
		return i.get()
	}
	if err := i.send(id, "dan/racer", "1.0", true, true, nil, nil); err == nil || !strings.Contains(err.Error(), "sign in") {
		t.Fatal(err)
	}
	if err := i.login(); err != nil {
		t.Fatal(err)
	}
	if s := wait(); !s.Signed || s.Err != "" {
		t.Fatal(s)
	}
	if err := i.send(id, "https://dan.itch.io/racer", "1.0; rm -rf", true, true, nil, nil); err == nil {
		t.Fatal("took a bad version")
	}
	if err := i.send(id, "https://dan.itch.io/racer", "1.1", true, true, nil, nil); err != nil {
		t.Fatal(err)
	}
	if s := wait(); s.Done != "https://dan.itch.io/racer" || s.Err != "" {
		t.Fatal(s)
	}
	b, _ := os.ReadFile(said)
	l := strings.Split(strings.TrimSpace(string(b)), "\n")
	if len(l) != 2 || !strings.HasPrefix(l[0], "push --json --if-changed --userversion 1.1 --identity ") || !strings.HasSuffix(l[0], "Racer web.zip dan/racer:web") || !strings.HasSuffix(l[1], " dan/racer:windows") {
		t.Fatal(l)
	}
	if left, _ := filepath.Glob(filepath.Join(dataDir, "itch-*")); len(left) > 0 {
		t.Fatal("left files behind")
	}
	os.WriteFile(filepath.Join(d, "fail"), nil, 0644)
	i.send(id, "dan/racer", "", false, true, nil, nil)
	if s := wait(); !strings.Contains(s.Err, "no game at https://dan.itch.io/racer") || s.Done != "" {
		t.Fatal(s)
	}
	if err := i.logout(); err != nil || i.get().Signed {
		t.Fatal("still signed in")
	}
}

func TestFolders(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	for _, n := range []string{"Race", "Race 2"} {
		if id, err := newProject(n, []byte(`{"name":"`+n+`","scenes":[]}`)); err != nil || id != n {
			t.Fatal(id, err)
		}
	}
	put := func(p string) {
		p = filepath.Join(homeDir, filepath.FromSlash(p))
		os.MkdirAll(filepath.Dir(p), 0755)
		os.WriteFile(p, []byte(p), 0644)
	}
	for _, p := range []string{"Finished games/Race.exe", "Finished games/Race web.zip", "Finished games/Old one.exe", "Finished games/note.txt", "Finished games/Race 2.exe", "Finished games/Race 2/Windows/Race 2.exe", "Shared/Race 2.crate", "Photos and videos/Race Photo 1.png", "Photos and videos/Race 2 Photo 1.png", "Photos and videos/Old one Replay 3.mp4", "Photos and videos/Gone Photo.png"} {
		put(p)
	}
	for range 2 { // doing it again changes nothing
		tidyFolders()
		var got []string
		filepath.Walk(homeDir, func(p string, i os.FileInfo, _ error) error {
			if r, _ := filepath.Rel(homeDir, p); !i.IsDir() && !strings.HasPrefix(r, "Projects") {
				got = append(got, filepath.ToSlash(r))
			}
			return nil
		})
		sort.Strings(got)
		want := "About these folders.txt|Finished games/Old one/Photos and videos/Replay 3.mp4|Finished games/Old one/Windows/Old one.exe|Finished games/Race 2.exe|Finished games/Race 2/Crate file/Race 2.crate|Finished games/Race 2/Photos and videos/Photo 1.png|Finished games/Race 2/Windows/Race 2.exe|Finished games/Race/Photos and videos/Photo 1.png|Finished games/Race/Web/Race web.zip|Finished games/Race/Windows/Race.exe|Finished games/note.txt|Photos and videos/Gone Photo.png"
		if s := strings.Join(got, "|"); s != want {
			t.Fatal(s)
		}
	}
	if exists(filepath.Join(homeDir, "Shared")) {
		t.Fatal("left an empty folder")
	}
}

func TestVersions(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	game := func(n int) []byte { return fmt.Appendf(nil, `{"name":"G","n":%d,"scenes":[{"objects":[{},{}]}]}`, n) }
	id, err := newProject("G", game(0))
	if err != nil {
		t.Fatal(err)
	}
	old := func(d time.Duration) { os.Chtimes(projFile(id), time.Now().Add(-d), time.Now().Add(-d)) }
	list := func() []Version { l, _ := listVersions(id); return l }
	saveProject(id, game(1)) // right after it was made: the start is always kept
	if l := list(); len(l) != 1 || l[0].Things != 2 || l[0].Scenes != 1 || l[0].Why != "auto" {
		t.Fatal(l)
	}
	saveProject(id, game(2))
	if len(list()) != 1 {
		t.Fatal("kept a copy of every save")
	}
	os.RemoveAll(versionDir(id))
	old(26 * time.Hour) // yesterday's work, then something new today
	saveProject(id, game(3))
	l := list()
	if len(l) != 1 {
		t.Fatal(l)
	}
	if b, err := getVersion(id, l[0].V); err != nil || string(b) != string(game(2)) {
		t.Fatal(string(b), err)
	}
	b, _ := readProject(id)
	v, err := keepVersion(id, b, time.Now(), "named", "Before the bridge")
	if err != nil || v.Name != "Before the bridge" || len(list()) != 2 || list()[0].Name != "Before the bridge" {
		t.Fatal(v, err, list())
	}
	if w, _ := keepVersion(id, b, time.Now(), "ai", "x"); w.V != v.V || len(list()) != 2 {
		t.Fatal("kept the same thing twice")
	}
	for _, bad := range []string{"../project", "", "2027-01-01 10-00-00.000/../../project"} {
		if _, err := getVersion(id, bad); err == nil {
			t.Fatal(bad)
		}
	}
	os.RemoveAll(versionDir(id)) // months of work
	now := time.Now()
	for d := range 200 {
		for h := range 24 {
			at := now.Add(-time.Duration(d)*24*time.Hour - time.Duration(h)*time.Hour - 10*time.Minute)
			os.MkdirAll(versionDir(id), 0755)
			var z bytes.Buffer
			g := gzip.NewWriter(&z)
			g.Extra, _ = json.Marshal(Version{At: at.UnixMilli(), Why: map[bool]string{true: "named", false: "auto"}[d == 150 && h == 3]})
			g.Write(game(d*100 + h))
			g.Close()
			os.WriteFile(versionFile(id, at.Format(versionTime)), z.Bytes(), 0644)
		}
	}
	thin(id, list(), now)
	l = list()
	named := 0
	for _, v := range l {
		if v.Why == "named" {
			named++
		}
	}
	if n := len(l); named != 1 || n < 24*7+80 || n > 24*7+83+20 {
		t.Fatal(n, named)
	}
	var z bytes.Buffer
	if err := packProject(&z, id, "thumb.jpg"); err != nil || z.Len() > 2000 {
		t.Fatal("old versions went into a shared game", z.Len(), err)
	}
}

func TestBoard(t *testing.T) {
	homeDir, dataDir = t.TempDir(), t.TempDir()
	id, _ := newProject("G", []byte(`{"name":"G","scenes":[]}`))
	glb := append([]byte("glTF"), make([]byte, 30)...)
	n, err := addFile(id, "shed.glb", glb)
	if err != nil {
		t.Fatal(err)
	}
	objs := `[{"kind":"model","name":"Shed","model":"assets/` + n + `","script":"game.win()"},{"kind":"car","model":"lib/muscle.glb","engine":"made/e1","texture":""}]`
	if err := savePiece(id, "Shed", []byte(objs), []byte(`[{"id":"e1","kind":"engine"}]`)); err != nil {
		t.Fatal(err)
	}
	pic := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(append([]byte{0xff, 0xd8}, make([]byte, 200)...))
	p, scripts, err := packPiece("Shed", pieceMeta{Name: " My  shed/../x ", About: "a", Kind: "nope", By: "Dan"}, pic)
	if err != nil || scripts != 1 || filepath.Dir(p) != filepath.Join(homeDir, "Pieces to share") {
		t.Fatal(p, scripts, err)
	}
	z, _ := os.ReadFile(p)
	sum := sha256.Sum256(z)
	good := hex.EncodeToString(sum[:])
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/index.json":
			fmt.Fprintf(w, `{"pieces":[{"id":"a","name":"Shed: big","by":"Dan","size":9,"sha256":"%s"},{"id":"b","name":"Bad","size":9,"sha256":"%s"},{"id":"../x","name":"No","size":9,"sha256":"%s"}]}`, good, strings.Repeat("0", 64), good)
		case "/p/a.zip", "/p/b.zip":
			w.Write(z)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	t.Setenv("CRATE_BOARD", srv.URL)
	l, err := boardList(true)
	if err != nil || len(l) != 2 {
		t.Fatal(l, err)
	}
	got, err := boardTake("a")
	if err != nil || got == "Shed" {
		t.Fatal(got, err)
	}
	b, err := takePiece(id, got)
	if err != nil || strings.Contains(string(b), "script") || !strings.Contains(string(b), "assets/shed.glb") {
		t.Fatal(string(b), err)
	}
	if s, _ := os.ReadFile(filepath.Join(pieceDir(got), "sounds.json")); !strings.Contains(string(s), "e1") {
		t.Fatal("lost its sound")
	}
	if again, _ := boardTake("a"); again != got {
		t.Fatal("took it twice")
	}
	if _, err := boardTake("b"); err == nil || !strings.Contains(err.Error(), "threw it away") {
		t.Fatal(err)
	}
	for _, bad := range []string{`[]`, `{}`, `[{"kind":"model","model":"https://x/y.glb"}]`, `[{"kind":"box","texture":"../x"}]`, `[{"kind":"sign","text":"go to http://x"}]`, `[{"kind":"BOX<"}]`} {
		if _, _, err := cleanPiece([]byte(bad)); err == nil {
			t.Fatal("let through", bad)
		}
	}
	if u := postPage("A & B"); !strings.Contains(u, "template=piece.yml") || !strings.Contains(u, "A+%26+B") {
		t.Fatal(u)
	}
}
