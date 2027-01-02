package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Pieces that people share. The collection is a branch of Crate Engine's own GitHub repository: a list, and a small
// .zip and a picture for each piece. People post through a GitHub issue, tools/pieces.py checks the file there, and
// nothing joins the list until the repository's owner approves it.

const pieceMost = 25 << 20 // the biggest .zip GitHub takes in an issue

type boardItem struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	About  string `json:"about"`
	Kind   string `json:"kind"`
	By     string `json:"by"`
	Things int    `json:"things"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
	At     string `json:"at"`
	Have   string `json:"have"` // its name in Your pieces, if it's there already
}
type pieceMeta struct {
	Format  int             `json:"format"`
	Name    string          `json:"name"`
	About   string          `json:"about"`
	Kind    string          `json:"kind"`
	By      string          `json:"by"`
	Objects json.RawMessage `json:"objects"`
	Sounds  json.RawMessage `json:"sounds,omitempty"`
}

var reBoard = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,60}$`)
var pieceKinds = map[string]bool{"cars": true, "tracks": true, "buildings": true, "scenery": true, "people": true, "action": true, "other": true}

func boardAt() string {
	if b := os.Getenv("CRATE_BOARD"); b != "" { // for tests
		return b
	}
	return "https://raw.githubusercontent.com/" + repo + "/pieces"
}

var board struct {
	sync.Mutex
	list []boardItem
	at   time.Time
	pics map[string][]byte
}

func boardGet(path string, max int64) ([]byte, error) {
	c, stop := context.WithTimeout(context.Background(), 2*time.Minute)
	defer stop()
	var b bytes.Buffer
	err := fetch(c, boardAt()+"/"+path, &b, max)
	if errors.Is(err, errNoRelease) {
		err = errors.New("the collection isn't there right now. Try again later")
	}
	return b.Bytes(), err
}
func boardList(fresh bool) ([]boardItem, error) {
	board.Lock()
	defer board.Unlock()
	if board.list == nil || fresh || time.Since(board.at) > 5*time.Minute {
		b, err := boardGet("index.json", 8<<20)
		if err != nil {
			return nil, err
		}
		var x struct{ Pieces []boardItem }
		if json.Unmarshal(b, &x) != nil {
			return nil, errors.New("the collection's list couldn't be read. Try again later")
		}
		l := []boardItem{}
		for _, p := range x.Pieces {
			if reBoard.MatchString(p.ID) && p.Name != "" && len(p.SHA256) == 64 && p.Size > 0 && p.Size <= pieceMost {
				l = append(l, p)
			}
		}
		board.list, board.at = l, time.Now()
	}
	have := map[string]string{}
	for _, n := range listPieces() {
		if b, err := os.ReadFile(filepath.Join(pieceDir(n), "from.json")); err == nil {
			var f struct{ ID string }
			json.Unmarshal(b, &f)
			have[f.ID] = n
		}
	}
	o := append([]boardItem{}, board.list...)
	for i := range o {
		o[i].Have = have[o[i].ID]
	}
	return o, nil
}
func boardPic(id string) ([]byte, error) {
	if !reBoard.MatchString(id) {
		return nil, errGone
	}
	board.Lock()
	b := board.pics[id]
	board.Unlock()
	if b != nil {
		return b, nil
	}
	b, err := boardGet("p/"+id+".jpg", 1<<20)
	if err == nil && (len(b) < 4 || b[0] != 0xff || b[1] != 0xd8) {
		err = errors.New("that isn't a picture")
	}
	if err != nil {
		return nil, err
	}
	board.Lock()
	if board.pics == nil || len(board.pics) > 400 {
		board.pics = map[string][]byte{}
	}
	board.pics[id] = b
	board.Unlock()
	return b, nil
}

// boardTake downloads a piece into Your pieces and says what it's called there.
func boardTake(id string) (string, error) {
	l, err := boardList(false)
	if err != nil {
		return "", err
	}
	for _, p := range l {
		if p.ID != id {
			continue
		}
		if p.Have != "" {
			return p.Have, nil
		}
		b, err := boardGet("p/"+id+".zip", pieceMost)
		if err != nil {
			return "", err
		}
		if s := sha256.Sum256(b); hex.EncodeToString(s[:]) != p.SHA256 {
			return "", errors.New("that piece didn't arrive in one piece, so I threw it away. Try again")
		}
		n, err := unpackPiece(b, p.Name)
		if err == nil {
			f, _ := json.Marshal(M{"id": p.ID, "by": p.By})
			writeFile(filepath.Join(pieceDir(n), "from.json"), f)
		}
		return n, err
	}
	return "", errors.New("that piece isn't in the collection any more")
}

// ---- what a shared piece may hold ----

var rePath = regexp.MustCompile(`^(lib/[\w-]+\.glb|assets/[^/\\]+)$`)
var rePlain = regexp.MustCompile(`^[a-z]{0,20}$`)
var errPiece = errors.New("that file isn't a piece from Crate Engine")

// cleanPiece takes out scripts, and refuses anything that reaches outside the game. Rules are fine: they can only do what the engine lets them.
func cleanPiece(raw []byte) (out []byte, scripts int, err error) {
	var l []map[string]any
	if json.Unmarshal(raw, &l) != nil || len(l) == 0 {
		return nil, 0, errPiece
	}
	if len(l) > 600 {
		return nil, 0, errors.New("a piece can have at most 600 things in it")
	}
	var bad string
	var walk func(key string, v any)
	walk = func(key string, v any) {
		switch x := v.(type) {
		case map[string]any:
			for k, q := range x {
				walk(k, q)
			}
		case []any:
			for _, q := range x {
				walk(key, q)
			}
		case string:
			s := strings.ToLower(x)
			if strings.Contains(s, "://") || strings.HasPrefix(s, "//") || strings.Contains(s, "javascript:") || strings.HasPrefix(s, "data:") {
				bad = "it has a web address in it"
			}
			if key == "model" && !rePath.MatchString(x) && x != "" || key == "texture" && !rePath.MatchString(x) && !rePlain.MatchString(x) {
				bad = "it uses a file that isn't part of it"
			}
			if len(x) > 600_000 {
				bad = "one of its texts is far too long"
			}
		}
	}
	for _, o := range l {
		if k, _ := o["kind"].(string); k == "" || !rePlain.MatchString(k) {
			return nil, 0, errPiece
		}
		if s, _ := o["script"].(string); strings.TrimSpace(s) != "" {
			scripts++
		}
		delete(o, "script")
		walk("", o)
	}
	if bad != "" {
		return nil, 0, errors.New("that piece can't be used: " + bad)
	}
	out, err = json.Marshal(l)
	return out, scripts, err
}
func freePiece(name string) string {
	n := fileName(name, "Piece")
	o := n
	for i := 2; exists(pieceDir(o)); i++ {
		o = fmt.Sprintf("%s %d", n, i)
	}
	return o
}
func unpackPiece(b []byte, name string) (string, error) {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return "", errPiece
	}
	var m pieceMeta
	files := map[string][]byte{}
	total := int64(0)
	if len(z.File) > 80 {
		return "", errPiece
	}
	for _, f := range z.File {
		sub, isFile := strings.CutPrefix(f.Name, "files/")
		if f.Name != "piece.json" && !(isFile && okName(sub) && fileKinds[strings.ToLower(filepath.Ext(sub))]) {
			continue
		}
		r, err := f.Open()
		if err != nil {
			return "", errPiece
		}
		x, err := io.ReadAll(io.LimitReader(r, 100<<20))
		r.Close()
		if total += int64(len(x)); err != nil || total > 200<<20 {
			return "", errors.New("that piece is damaged or too big")
		}
		if f.Name == "piece.json" {
			if json.Unmarshal(x, &m) != nil {
				return "", errPiece
			}
		} else {
			files[sub] = x
		}
	}
	o, _, err := cleanPiece(m.Objects)
	if err != nil {
		return "", err
	}
	if name == "" {
		name = m.Name
	}
	n := freePiece(name)
	d := pieceDir(n)
	if err := os.MkdirAll(filepath.Join(d, "files"), 0755); err != nil {
		return "", errors.New("Windows wouldn't let me save that")
	}
	for k, x := range files {
		if strings.ToLower(filepath.Ext(k)) == ".glb" && (len(x) < 20 || string(x[:4]) != "glTF") {
			continue
		}
		if err := writeFile(filepath.Join(d, "files", k), x); err != nil {
			return "", errors.New("Windows wouldn't let me save that. Is the disk full?")
		}
	}
	if json.Valid(m.Sounds) {
		writeFile(filepath.Join(d, "sounds.json"), m.Sounds)
	}
	return n, writeFile(filepath.Join(d, "piece.json"), o)
}

// packPiece makes the .zip to post. It also says how many scripts were left out.
func packPiece(name string, m pieceMeta, picture string) (path string, scripts int, err error) {
	if !okName(name) {
		return "", 0, errGone
	}
	raw, err := os.ReadFile(filepath.Join(pieceDir(name), "piece.json"))
	if err != nil {
		return "", 0, errors.New("that piece isn't there any more")
	}
	if m.Objects, scripts, err = cleanPiece(raw); err != nil {
		return "", 0, err
	}
	m.Sounds, _ = os.ReadFile(filepath.Join(pieceDir(name), "sounds.json"))
	if !json.Valid(m.Sounds) {
		m.Sounds = nil
	}
	m.Format = 1
	if !pieceKinds[m.Kind] {
		m.Kind = "other"
	}
	cut := func(s string, n int) string {
		s = strings.Join(strings.Fields(s), " ")
		if r := []rune(s); len(r) > n {
			s = string(r[:n])
		}
		return s
	}
	m.Name, m.About, m.By = cut(m.Name, 40), cut(m.About, 240), cut(m.By, 30)
	if m.Name == "" {
		m.Name = name
	}
	_, s, _ := strings.Cut(picture, "base64,")
	pic, err := base64.StdEncoding.DecodeString(s)
	if err != nil || len(pic) < 100 || pic[0] != 0xff || len(pic) > 900<<10 {
		return "", 0, errors.New("the picture didn't work. Try again")
	}
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	put := func(n string, x []byte) {
		if f, e := z.Create(n); e == nil {
			f.Write(x)
		}
	}
	j, _ := json.Marshal(m)
	put("piece.json", j)
	put("picture.jpg", pic)
	for _, q := range reAsset.FindAllSubmatch(m.Objects, -1) {
		n := string(q[1])
		if x, err := os.ReadFile(filepath.Join(pieceDir(name), "files", n)); err == nil && okName(n) {
			put("files/"+n, x)
		}
	}
	z.Close()
	if b.Len() > pieceMost {
		return "", 0, fmt.Errorf("that piece is %d MB, and GitHub takes at most 25 MB. Use smaller models or pictures", b.Len()>>20)
	}
	d := filepath.Join(homeDir, "Pieces to share")
	if err := os.MkdirAll(d, 0755); err != nil {
		return "", 0, errors.New("Windows wouldn't let me make a folder for it")
	}
	path = filepath.Join(d, strings.ReplaceAll(fileName(m.Name, "Piece"), " ", "-")+".zip")
	return path, scripts, writeFile(path, b.Bytes())
}
func postPage(name string) string {
	return "https://github.com/" + repo + "/issues/new?" + url.Values{"template": {"piece.yml"}, "title": {"[Piece] " + name}}.Encode()
}

func boardRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /api/board", func(w http.ResponseWriter, r *http.Request) {
		l, err := boardList(r.URL.Query().Get("fresh") != "")
		reply(w, l, err)
	})
	m.HandleFunc("GET /api/board/pic", func(w http.ResponseWriter, r *http.Request) {
		b, err := boardPic(r.URL.Query().Get("id"))
		if err != nil {
			reply(w, nil, err)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Cache-Control", "max-age=3600")
		w.Write(b)
	})
	do := func(p string, f func(r *http.Request, q map[string]string) (any, error)) {
		m.HandleFunc("POST /api/board/"+p, func(w http.ResponseWriter, r *http.Request) {
			q := map[string]string{}
			if err := body(r, &q); err != nil && !errors.Is(err, io.EOF) {
				reply(w, nil, errors.New("that didn't arrive in one piece"))
				return
			}
			v, err := f(r, q)
			reply(w, v, err)
		})
	}
	do("take", func(_ *http.Request, q map[string]string) (any, error) {
		n, err := boardTake(q["id"])
		return M{"name": n}, err
	})
	do("pack", func(_ *http.Request, q map[string]string) (any, error) {
		p, n, err := packPiece(q["piece"], pieceMeta{Name: q["name"], About: q["about"], Kind: q["kind"], By: q["by"]}, q["picture"])
		if err == nil {
			showFile(p)
		}
		return M{"path": p, "scripts": n}, err
	})
	do("post", func(_ *http.Request, q map[string]string) (any, error) {
		openURL(postPage(q["name"]))
		return M{"ok": true}, nil
	})
	m.HandleFunc("POST /api/board/import", func(w http.ResponseWriter, r *http.Request) { // a piece someone sent as a file
		b, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, pieceMost))
		if err != nil {
			reply(w, nil, errors.New("that file is too big for a piece"))
			return
		}
		n, err := unpackPiece(b, "")
		reply(w, M{"name": n}, err)
	})
}
