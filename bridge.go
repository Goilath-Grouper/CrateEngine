package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---- Body Shop, opened inside Crate Engine ----

var reShop = regexp.MustCompile(`(?i)^body ?shop.*\.exe$`)

// isShop checks that a program really is a Body Shop that can be opened in a tab.
func isShop(p string) bool {
	if p == "" {
		return false
	}
	f, err := os.Open(p)
	if err != nil {
		return false
	}
	defer f.Close()
	mark, buf, keep := []byte("BODYSHOP_"+"URLFILE"), make([]byte, 1<<20), 0
	for {
		n, err := f.Read(buf[keep:])
		if bytes.Contains(buf[:keep+n], mark) {
			return true
		}
		if err != nil {
			return false
		}
		if t := keep + n; t > len(mark) {
			copy(buf, buf[t-len(mark):t])
			keep = len(mark)
		} else {
			keep = t
		}
	}
}

// findShop looks where Body Shop has been used before: where the user pointed, then the chat apps it's connected to, then the usual folders.
func findShop() string {
	if p := settings().ShopExe; isShop(p) {
		return p
	}
	var l []string
	h, _ := os.UserHomeDir()
	for _, c := range append(claudeFiles(), filepath.Join(h, ".lmstudio", "mcp.json")) {
		var d struct {
			S map[string]struct{ Command string } `json:"mcpServers"`
		}
		if b, err := os.ReadFile(c); err == nil && json.Unmarshal(b, &d) == nil {
			l = append(l, d.S["body-shop"].Command)
		}
	}
	for _, d := range []string{filepath.Join(h, "Desktop"), documentsDir(), filepath.Join(documentsDir(), "Body Shop"), filepath.Join(h, "Downloads")} {
		es, _ := os.ReadDir(d)
		for _, e := range es {
			if reShop.MatchString(e.Name()) {
				l = append(l, filepath.Join(d, e.Name()))
			} else if e.IsDir() && strings.HasPrefix(strings.ToLower(strings.ReplaceAll(e.Name(), " ", "")), "bodyshop") {
				in, _ := os.ReadDir(filepath.Join(d, e.Name()))
				for _, f := range in {
					if reShop.MatchString(f.Name()) {
						l = append(l, filepath.Join(d, e.Name(), f.Name()))
					}
				}
			}
		}
	}
	for _, p := range l {
		if isShop(p) {
			edit(func(s *Settings) { s.ShopExe = p })
			return p
		}
	}
	return ""
}

var shopRun struct {
	mu  sync.Mutex
	url string
	cmd *exec.Cmd
	end chan bool
}

// openShop starts Body Shop without its own window and says where to show it. It closes by itself once the tab has been gone for a while.
func openShop() (string, error) {
	r := &shopRun
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.cmd != nil {
		select {
		case <-r.end:
			r.cmd = nil
		default:
			return r.url, nil
		}
	}
	p := findShop()
	if p == "" {
		return "", errors.New("")
	}
	uf := filepath.Join(dataDir, "shop.url")
	os.Remove(uf)
	c := exec.Command(p)
	c.Env = append(os.Environ(), "BODYSHOP_URLFILE="+uf)
	c.Dir = filepath.Dir(p)
	if err := c.Start(); err != nil {
		return "", errors.New("Body Shop wouldn't start. Try opening it on its own once")
	}
	end := make(chan bool)
	go func() { c.Wait(); close(end) }()
	for i := 0; i < 150; i++ {
		if b, err := os.ReadFile(uf); err == nil && bytes.HasPrefix(b, []byte("http://127.0.0.1:")) {
			os.Remove(uf)
			r.cmd, r.url, r.end = c, string(b), end
			return r.url, nil
		}
		select {
		case <-end:
			return "", errors.New("Body Shop closed again right away. Try opening it on its own once")
		case <-time.After(100 * time.Millisecond):
		}
	}
	c.Process.Kill()
	return "", errors.New("Body Shop took too long to start")
}

type shopStory struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	made  time.Time
}

func shopStories() []shopStory {
	o := []shopStory{}
	d := filepath.Join(shopDir(), "Stories")
	es, _ := os.ReadDir(d)
	for _, e := range es {
		id, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || !okName(id) {
			continue
		}
		var s struct {
			Title  string
			Scenes []any
		}
		if b, err := os.ReadFile(filepath.Join(d, e.Name())); err == nil && json.Unmarshal(b, &s) == nil && len(s.Scenes) > 0 {
			i, _ := e.Info()
			o = append(o, shopStory{id, s.Title, i.ModTime()})
		}
	}
	sort.Slice(o, func(i, j int) bool { return o[i].made.After(o[j].made) })
	return o
}

// ---- pieces: a few things saved together, for use in any game ----

func pieceDir(name string) string { return filepath.Join(homeDir, "Pieces", name) }
func listPieces() []string {
	o := []string{}
	es, _ := os.ReadDir(filepath.Join(homeDir, "Pieces"))
	for _, e := range es {
		if _, err := os.Stat(filepath.Join(pieceDir(e.Name()), "piece.json")); err == nil {
			o = append(o, e.Name())
		}
	}
	return o
}

var reAsset = regexp.MustCompile(`"assets/([^"\\/]+)"`)

func savePiece(project, name string, objects, sounds []byte) error {
	name = fileName(name, "Piece")
	if !json.Valid(objects) {
		return errors.New("that couldn't be saved")
	}
	d := pieceDir(name)
	os.RemoveAll(filepath.Join(d, "files"))
	os.Remove(filepath.Join(d, "from.json")) // it's the user's own now
	os.Remove(filepath.Join(d, "sounds.json"))
	if err := os.MkdirAll(filepath.Join(d, "files"), 0755); err != nil {
		return errors.New("Windows wouldn't let me save that")
	}
	for _, m := range reAsset.FindAllSubmatch(objects, -1) {
		p, err := filePath(project, string(m[1]))
		if err != nil {
			continue
		}
		if b, err := os.ReadFile(p); err == nil {
			if err := writeFile(filepath.Join(d, "files", string(m[1])), b); err != nil {
				return errors.New("Windows wouldn't let me save that")
			}
		}
	}
	if len(sounds) > 2 && json.Valid(sounds) {
		writeFile(filepath.Join(d, "sounds.json"), sounds)
	}
	return writeFile(filepath.Join(d, "piece.json"), objects)
}
func takePiece(project, name string) (json.RawMessage, error) {
	if !okName(name) {
		return nil, errors.New("that piece isn't there any more")
	}
	b, err := os.ReadFile(filepath.Join(pieceDir(name), "piece.json"))
	if err != nil {
		return nil, errors.New("that piece isn't there any more")
	}
	done := map[string]bool{}
	for _, m := range reAsset.FindAllSubmatch(b, -1) {
		n := string(m[1])
		if done[n] || !okName(n) {
			continue
		}
		done[n] = true
		f, err := os.ReadFile(filepath.Join(pieceDir(name), "files", n))
		if err != nil {
			continue
		}
		to, err := addFile(project, n, f)
		if err != nil {
			return nil, err
		}
		if to != n {
			b = bytes.ReplaceAll(b, []byte(`"assets/`+n+`"`), []byte(`"assets/`+to+`"`))
		}
	}
	return b, nil
}

// ---- photos and videos ----

var shotKinds = map[string]bool{".png": true, ".mp4": true, ".webm": true}

func saveShot(dir string, r *http.Request) (any, error) {
	n := r.URL.Query().Get("name")
	ext := strings.ToLower(filepath.Ext(n))
	if !shotKinds[ext] {
		return nil, errors.New("that isn't a picture or a video")
	}
	os.MkdirAll(dir, 0755)
	p := filepath.Join(dir, fileName(strings.TrimSuffix(n, filepath.Ext(n)), "Photo")+" "+time.Now().Format("2006-01-02 15-04-05")+ext)
	f, err := os.Create(p)
	if err != nil {
		return nil, errors.New("Windows wouldn't let me save that")
	}
	_, err = io.Copy(f, http.MaxBytesReader(nil, r.Body, 4<<30))
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(p)
		return nil, errors.New("that couldn't be saved. Is the drive full?")
	}
	return M{"path": p, "where": where(dir)}, nil
}

// saveSound keeps a sound from the sound maker as a .wav, for use anywhere.
func saveSound(r *http.Request) (any, error) {
	b, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, 64<<20))
	if err != nil || len(b) < 44 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WAVE" {
		return nil, errors.New("that isn't a sound")
	}
	d, err := outDir(r.URL.Query().Get("id"), outSounds)
	if err != nil {
		return nil, err
	}
	p := filepath.Join(d, fileName(r.URL.Query().Get("name"), "Sound")+".wav")
	if err := writeFile(p, b); err != nil {
		return nil, errors.New("Windows wouldn't let me save that. Is it open in another program?")
	}
	return M{"path": p, "where": where(d)}, nil
}

// where says a folder the way a person would.
func where(d string) string {
	if r, err := filepath.Rel(filepath.Dir(documentsDir()), d); err == nil && !strings.HasPrefix(r, "..") {
		return strings.ReplaceAll(r, string(filepath.Separator), ", ")
	}
	return d
}

// bridgeRoutes adds all of the above to the editor's own address.
func bridgeRoutes(m *http.ServeMux, get func(string, func(*http.Request) (any, error))) {
	get("shop/stories", func(*http.Request) (any, error) { return shopStories(), nil })
	m.HandleFunc("GET /api/shop/story", func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id")
		b, err := os.ReadFile(filepath.Join(shopDir(), "Stories", id+".json"))
		if !okName(id) || err != nil || !json.Valid(b) {
			reply(w, nil, errors.New("that story isn't there any more"))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	get("pieces", func(*http.Request) (any, error) { return listPieces(), nil })
	m.HandleFunc("POST /api/shot", func(w http.ResponseWriter, r *http.Request) {
		d, err := outDir(r.URL.Query().Get("id"), outShots)
		if err != nil {
			reply(w, nil, err)
			return
		}
		v, err := saveShot(d, r)
		reply(w, v, err)
	})
	m.HandleFunc("POST /api/sound/save", func(w http.ResponseWriter, r *http.Request) { v, err := saveSound(r); reply(w, v, err) })
}

// iconned gives back the program with another icon, or nil if that didn't work.
func iconned(exe []byte, icon []string) []byte {
	var pics [][]byte
	for _, s := range icon {
		if b, err := base64.StdEncoding.DecodeString(s); err == nil && len(b) < 2<<20 && bytes.HasPrefix(b, []byte("\x89PNG")) {
			pics = append(pics, b)
		}
	}
	if len(pics) == 0 || len(pics) > 10 {
		return nil
	}
	t := filepath.Join(dataDir, "icon.tmp.exe")
	defer os.Remove(t)
	if os.WriteFile(t, exe, 0644) != nil || setIcon(t, pics) != nil {
		return nil
	}
	b, err := os.ReadFile(t)
	if err != nil || len(b) < len(exe)/2 {
		return nil
	}
	return b
}
