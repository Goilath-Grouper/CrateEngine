package main

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type Proj struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Changed int64  `json:"changed"`
	Thumb   int64  `json:"thumb"`
}

const maxProject = 64 << 20

func projFile(id string) string { return filepath.Join(projDir(), id, "project.json") }
func listProjects() []Proj {
	o := []Proj{}
	es, _ := os.ReadDir(projDir())
	for _, e := range es {
		st, err := os.Stat(projFile(e.Name()))
		if err != nil {
			continue
		}
		p := Proj{ID: e.Name(), Name: e.Name(), Changed: st.ModTime().UnixMilli()}
		if t, err := os.Stat(filepath.Join(projDir(), e.Name(), "thumb.jpg")); err == nil {
			p.Thumb = t.ModTime().UnixMilli()
		}
		o = append(o, p)
	}
	sort.Slice(o, func(i, j int) bool { return o[i].Changed > o[j].Changed })
	return o
}
func readProject(id string) ([]byte, error) {
	if !okName(id) {
		return nil, errGone
	}
	b, err := os.ReadFile(projFile(id))
	if err != nil {
		return nil, errGone
	}
	if !json.Valid(b) {
		if b, err = os.ReadFile(projFile(id) + ".bak"); err != nil || !json.Valid(b) {
			return nil, errors.New("this game's file is damaged")
		}
	}
	return b, nil
}
func freeProject(name string) string {
	n := fileName(name, "My game")
	o := n
	for i := 2; ; i++ {
		if _, err := os.Stat(filepath.Join(projDir(), o)); errors.Is(err, os.ErrNotExist) {
			return o
		}
		o = fmt.Sprintf("%s %d", n, i)
	}
}
func newProject(name string, body json.RawMessage) (string, error) {
	id := freeProject(name)
	if err := os.MkdirAll(filepath.Join(projDir(), id, "files"), 0755); err != nil {
		return "", fmt.Errorf("couldn't make a folder in %s", projDir())
	}
	return id, saveProject(id, body)
}
func saveProject(id string, body json.RawMessage) error {
	if !okName(id) {
		return errGone
	}
	if _, err := os.Stat(filepath.Join(projDir(), id)); err != nil {
		return errGone
	}
	if len(body) < 2 || body[0] != '{' || !json.Valid(body) {
		return errors.New("that isn't a game")
	}
	p := projFile(id)
	if old, err := os.Stat(p); err == nil { // a copy from a while ago, in case something goes wrong
		b, e := os.Stat(p + ".bak")
		late := e != nil || old.ModTime().Sub(b.ModTime()) > 10*time.Minute
		if x, e := os.ReadFile(p); e == nil && json.Valid(x) {
			if late {
				writeFile(p+".bak", x)
			}
			if !bytes.Equal(x, body) {
				beforeSave(id, x, old.ModTime())
			}
		}
	}
	if err := writeFile(p, body); err != nil {
		return errors.New("Windows wouldn't let me save. Is the disk full, or the folder locked?")
	}
	return nil
}
func deleteProject(id string) error {
	if !okName(id) {
		return errGone
	}
	d := filepath.Join(homeDir, "Deleted games")
	os.MkdirAll(d, 0755)
	if err := os.Rename(filepath.Join(projDir(), id), filepath.Join(d, id+" "+time.Now().Format("2006-01-02 150405"))); err != nil {
		return errors.New("Windows wouldn't let me move that game. Close anything that has its files open")
	}
	return nil
}

// ---- a game's own files: models, sounds ----
var fileKinds = map[string]bool{".glb": true, ".gltf": true, ".mp3": true, ".wav": true, ".ogg": true, ".m4a": true, ".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true}

func filePath(id, name string) (string, error) {
	if !okName(id) || !okName(name) || !fileKinds[strings.ToLower(filepath.Ext(name))] {
		return "", errors.New("I can take .glb models, sounds (.mp3, .wav, .ogg, .m4a) and pictures (.png, .jpg, .webp, .gif)")
	}
	return filepath.Join(projDir(), id, "files", name), nil
}
func listFiles(id string) []string {
	o := []string{}
	if okName(id) {
		es, _ := os.ReadDir(filepath.Join(projDir(), id, "files"))
		for _, e := range es {
			if fileKinds[strings.ToLower(filepath.Ext(e.Name()))] {
				o = append(o, e.Name())
			}
		}
	}
	return o
}
func addFile(id, name string, b []byte) (string, error) {
	ext := strings.ToLower(filepath.Ext(name))
	base := fileName(strings.TrimSuffix(name, filepath.Ext(name)), "file")
	n := base + ext
	p, err := filePath(id, n)
	if err != nil {
		return "", err
	}
	if ext == ".glb" && (len(b) < 20 || string(b[:4]) != "glTF") {
		return "", errors.New("that .glb file isn't a 3D model I can read")
	}
	for i := 2; ; i++ {
		old, e := os.ReadFile(p)
		if e != nil || bytes.Equal(old, b) {
			break
		}
		n = fmt.Sprintf("%s %d%s", base, i, ext)
		p, _ = filePath(id, n)
	}
	os.MkdirAll(filepath.Dir(p), 0755)
	return n, writeFile(p, b)
}

// ---- sharing: one .crate file that holds the whole game ----
func packProject(w io.Writer, id string, withThumb string) error {
	b, err := readProject(id)
	if err != nil {
		return err
	}
	z := zip.NewWriter(w)
	put := func(n string, b []byte) error {
		h := &zip.FileHeader{Name: n, Method: zip.Deflate, Modified: time.Now()}
		f, err := z.CreateHeader(h)
		if err == nil {
			_, err = f.Write(b)
		}
		return err
	}
	if err := put("game.json", b); err != nil {
		return err
	}
	for _, n := range listFiles(id) {
		if !strings.Contains(string(b), jsonText("assets/"+n)) { // only what the game uses
			continue
		}
		x, err := os.ReadFile(filepath.Join(projDir(), id, "files", n))
		if err != nil {
			return fmt.Errorf("couldn't read %s", n)
		}
		if err := put("files/"+n, x); err != nil {
			return err
		}
	}
	if x, err := os.ReadFile(filepath.Join(projDir(), id, "thumb.jpg")); err == nil {
		put(withThumb, x)
	}
	return z.Close()
}
func jsonText(s string) string { b, _ := json.Marshal(s); return string(b[1 : len(b)-1]) }
func unpackProject(b []byte, name string) (string, error) {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		if json.Valid(b) && len(b) > 2 && b[0] == '{' { // a bare game.json works too
			var p struct{ Name string }
			json.Unmarshal(b, &p)
			if p.Name != "" {
				name = p.Name
			}
			return newProject(name, b)
		}
		return "", errors.New("that isn't a .crate game file")
	}
	var game []byte
	files := map[string][]byte{}
	var thumb []byte
	total := int64(0)
	for _, f := range z.File {
		n := f.Name
		sub, isFile := strings.CutPrefix(n, "files/")
		if n != "game.json" && n != "thumb.jpg" && !(isFile && okName(sub) && fileKinds[strings.ToLower(filepath.Ext(sub))]) {
			continue
		}
		r, err := f.Open()
		if err != nil {
			return "", errors.New("that .crate file is damaged")
		}
		x, err := io.ReadAll(io.LimitReader(r, 600<<20))
		r.Close()
		if total += int64(len(x)); err != nil || total > 2<<30 {
			return "", errors.New("that .crate file is damaged or too big")
		}
		switch {
		case n == "game.json":
			game = x
		case n == "thumb.jpg":
			thumb = x
		default:
			files[sub] = x
		}
	}
	if game == nil {
		return "", errors.New("there's no game inside that file")
	}
	var p struct{ Name string }
	json.Unmarshal(game, &p)
	if p.Name != "" {
		name = p.Name
	}
	id, err := newProject(name, game)
	if err != nil {
		return "", err
	}
	for n, x := range files {
		if err := writeFile(filepath.Join(projDir(), id, "files", n), x); err != nil {
			return id, err
		}
	}
	if thumb != nil {
		writeFile(filepath.Join(projDir(), id, "thumb.jpg"), thumb)
	}
	return id, nil
}
func saveThumb(id, data string) error {
	_, s, ok := strings.Cut(data, "base64,")
	b, err := base64.StdEncoding.DecodeString(s)
	if !ok || err != nil || !okName(id) || len(b) < 100 || b[0] != 0xff {
		return errors.New("that isn't a picture")
	}
	return writeFile(filepath.Join(projDir(), id, "thumb.jpg"), b)
}

// ---- a finished .exe: this program with the game added at the end ----
const gameMark = "CRATEGAME1"

func trace(s string) {
	if os.Getenv("CRATE_TRACE") != "" {
		fmt.Fprintln(os.Stderr, time.Now().Format("15:04:05.0"), s)
	}
}

// exportGame makes the finished .exe. icon holds the same picture as PNGs of falling sizes, or nothing to keep the usual one.
func exportGame(id string, icon []string) (string, error) {
	trace("start")
	self, err := selfPath()
	if err != nil {
		return "", err
	}
	exe, err := os.ReadFile(self)
	if err != nil {
		return "", errors.New("couldn't read the engine's own file")
	}
	trace("read the engine")
	if b := iconned(exe, icon); b != nil {
		exe = b
		trace("put the icon in")
	}
	var z bytes.Buffer
	if err := packProject(&z, id, "cover.jpg"); err != nil {
		return "", err
	}
	trace("packed the game")
	dir, err := outDir(id, outWin)
	if err != nil {
		return "", err
	}
	out := filepath.Join(dir, id+".exe")
	tail := binary.LittleEndian.AppendUint64(nil, uint64(z.Len()))
	b := make([]byte, 0, len(exe)+z.Len()+18)
	b = append(append(append(append(b, exe...), z.Bytes()...), tail...), gameMark...)
	if err := writeFile(out, b); err != nil {
		return "", fmt.Errorf("Windows wouldn't let me write %s. If the game is running, close it first", filepath.Base(out))
	}
	os.Chmod(out, 0755)
	trace("written")
	return out, nil
}

// myGame gives the game inside this .exe, if it is a finished one.
func myGame() *zip.Reader {
	p, err := selfPath()
	if err != nil {
		return nil
	}
	f, err := os.Open(p)
	if err != nil {
		return nil
	}
	st, err := f.Stat()
	t := make([]byte, 18)
	if err == nil && st.Size() > 18 {
		_, err = f.ReadAt(t, st.Size()-18)
	}
	if err != nil || string(t[8:]) != gameMark {
		f.Close()
		return nil
	}
	n := int64(binary.LittleEndian.Uint64(t))
	if n <= 0 || n > st.Size()-18 {
		f.Close()
		return nil
	}
	z, err := zip.NewReader(io.NewSectionReader(f, st.Size()-18-n, n), n) // f stays open while the game runs
	if err != nil {
		return nil
	}
	return z
}

// ---- models from Body Shop ----
type ShopItem struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Type  string  `json:"type"`
	Thumb bool    `json:"thumb"`
	HP    float64 `json:"hp"`
	KG    float64 `json:"kg"`
	Made  string  `json:"-"`
}

func shopDir() string {
	if d := os.Getenv("CRATE_SHOP"); d != "" {
		return d
	}
	if p := settings().ShopExe; p != "" { // a portable copy keeps its models beside itself
		if d := filepath.Join(filepath.Dir(p), "Body Shop data", "Models"); isDir(d) {
			return d
		}
	}
	return filepath.Join(documentsDir(), "Body Shop")
}
func isDir(p string) bool { s, err := os.Stat(p); return err == nil && s.IsDir() }
func shopItems() []ShopItem {
	o := []ShopItem{}
	es, _ := os.ReadDir(shopDir())
	for _, e := range es {
		b, err := os.ReadFile(filepath.Join(shopDir(), e.Name(), "recipe.json"))
		if err != nil {
			continue
		}
		var r struct {
			Name, Type, Made string
			Stats            struct {
				HP float64 `json:"horsepower"`
				LB float64 `json:"weight_lb"`
			}
		}
		if json.Unmarshal(b, &r) != nil || shopFile(e.Name(), r.Type) == "" {
			continue
		}
		_, t := os.Stat(filepath.Join(shopDir(), e.Name(), "thumb.png"))
		if r.Name == "" {
			r.Name = e.Name()
		}
		o = append(o, ShopItem{e.Name(), r.Name, r.Type, t == nil, r.Stats.HP, float64(int(r.Stats.LB * .4536)), r.Made})
	}
	sort.Slice(o, func(i, j int) bool { return o[i].Made > o[j].Made })
	return o
}

// shopFile picks the model to use: people need the one with bones.
func shopFile(id, kind string) string {
	d := filepath.Join(shopDir(), id)
	if kind == "character" {
		if m, _ := filepath.Glob(filepath.Join(d, "SK_*.glb")); len(m) > 0 {
			return m[0]
		}
	}
	p := filepath.Join(d, id+".glb")
	if _, err := os.Stat(p); err != nil {
		return ""
	}
	return p
}
func takeFromShop(project, asset string) (string, error) {
	for _, it := range shopItems() {
		if it.ID == asset {
			b, err := os.ReadFile(shopFile(it.ID, it.Type))
			if err != nil {
				return "", errors.New("couldn't read that model")
			}
			return addFile(project, it.Name+".glb", b)
		}
	}
	return "", errors.New("that model isn't in Body Shop any more")
}
