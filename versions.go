package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// Earlier versions of each game: small packed copies beside its project.json, thinned out as they age.
type Version struct {
	V      string `json:"v"`      // the file's name without its ending, which is the time
	At     int64  `json:"at"`     // when the game looked like this, in milliseconds
	Why    string `json:"why"`    // auto, named, ai or back
	Name   string `json:"name"`   // what the user called it, or what was about to happen
	Scenes int    `json:"scenes"` //
	Things int    `json:"things"` //
	Size   int64  `json:"size"`   //
}

const (
	versionGap  = 5 * time.Minute
	versionTime = "2006-01-02 15-04-05.000"
	versionMost = 400 << 20 // for one game
)

var versionMu sync.Mutex
var reKept = regexp.MustCompile(`^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.\d{3}$`)

func versionDir(id string) string     { return filepath.Join(projDir(), id, "versions") }
func versionFile(id, v string) string { return filepath.Join(versionDir(id), v+".json.gz") }

func readVersion(p string, all bool) (v Version, body []byte, err error) {
	f, err := os.Open(p)
	if err != nil {
		return v, nil, err
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return v, nil, err
	}
	json.Unmarshal(z.Extra, &v)
	v.V = strings.TrimSuffix(filepath.Base(p), ".json.gz")
	if t, e := time.ParseInLocation(versionTime, v.V, time.Local); e == nil && v.At == 0 {
		v.At = t.UnixMilli()
	}
	if s, e := f.Stat(); e == nil {
		v.Size = s.Size()
	}
	if all {
		body, err = io.ReadAll(io.LimitReader(z, maxProject*2))
	}
	return v, body, err
}

// newest first
func listVersions(id string) ([]Version, error) {
	o := []Version{}
	if !okName(id) {
		return o, errGone
	}
	es, _ := os.ReadDir(versionDir(id))
	for _, e := range es {
		if n, ok := strings.CutSuffix(e.Name(), ".json.gz"); ok && reKept.MatchString(n) {
			if v, _, err := readVersion(filepath.Join(versionDir(id), e.Name()), false); err == nil {
				o = append(o, v)
			}
		}
	}
	sort.Slice(o, func(i, j int) bool { return o[i].V > o[j].V })
	return o, nil
}
func getVersion(id, v string) ([]byte, error) {
	if !okName(id) || !reKept.MatchString(v) {
		return nil, errGone
	}
	_, b, err := readVersion(versionFile(id, v), true)
	if err != nil || !json.Valid(b) {
		return nil, errors.New("that version is damaged or gone")
	}
	return b, nil
}

// keepVersion stores a game as it was at a moment. It says nothing when it's the same as the newest one.
func keepVersion(id string, body []byte, at time.Time, why, name string) (Version, error) {
	versionMu.Lock()
	defer versionMu.Unlock()
	var p struct {
		Scenes []struct{ Objects []json.RawMessage }
	}
	if json.Unmarshal(body, &p) != nil {
		return Version{}, errors.New("that isn't a game")
	}
	l, err := listVersions(id)
	if err != nil {
		return Version{}, err
	}
	if len(l) > 0 && l[0].At <= at.UnixMilli() {
		if _, b, e := readVersion(versionFile(id, l[0].V), true); e == nil && bytes.Equal(b, body) {
			if why != "named" {
				return l[0], nil
			}
			os.Remove(versionFile(id, l[0].V)) // the same thing, now with a name
			if l[0].Why == "named" && name == "" {
				name = l[0].Name
			}
		}
	}
	for { // two in the same moment
		if _, e := os.Lstat(versionFile(id, at.Format(versionTime))); e != nil {
			break
		}
		at = at.Add(time.Millisecond)
	}
	if r := []rune(name); len(r) > 80 {
		name = string(r[:80])
	}
	v := Version{V: at.Format(versionTime), At: at.UnixMilli(), Why: why, Name: name, Scenes: len(p.Scenes)}
	for _, s := range p.Scenes {
		v.Things += len(s.Objects)
	}
	if err := os.MkdirAll(versionDir(id), 0755); err != nil {
		return v, errors.New("Windows wouldn't let me keep a copy")
	}
	var b bytes.Buffer
	z, _ := gzip.NewWriterLevel(&b, 6)
	z.Extra, _ = json.Marshal(v)
	z.Write(body)
	z.Close()
	v.Size = int64(b.Len())
	if err := writeFile(versionFile(id, v.V), b.Bytes()); err != nil {
		return v, errors.New("Windows wouldn't let me keep a copy. Is the disk full?")
	}
	thin(id, append([]Version{v}, l...), time.Now())
	return v, nil
}

// beforeSave keeps what is about to be written over, when the last copy is a while old.
func beforeSave(id string, old []byte, at time.Time) {
	l, err := listVersions(id)
	if err != nil || len(l) > 0 && at.Sub(time.UnixMilli(l[0].At)) < versionGap {
		return
	}
	keepVersion(id, old, at, "auto", "")
}

// thin keeps every copy for a day, then one an hour for a week, one a day for three months, and one a week after that.
// Versions with a name stay.
func thin(id string, l []Version, now time.Time) {
	sort.Slice(l, func(i, j int) bool { return l[i].At > l[j].At })
	seen, total := map[string]bool{}, int64(0)
	for i, v := range l {
		t, k := time.UnixMilli(v.At), ""
		switch age := now.Sub(t); {
		case v.Why == "named" || age < 24*time.Hour || v.Why != "auto" && age < 7*24*time.Hour:
		case age < 7*24*time.Hour:
			k = t.Format("2006-01-02 15")
		case age < 90*24*time.Hour:
			k = t.Format("2006-01-02")
		default:
			y, w := t.ISOWeek()
			k = time.Date(y, 1, w, 0, 0, 0, 0, time.UTC).Format("2006 w 002")
		}
		total += v.Size
		if v.Why != "named" && i > 0 && (k != "" && seen[k] || total > versionMost) {
			os.Remove(versionFile(id, v.V))
			total -= v.Size
			continue
		}
		seen[k] = true
	}
}
func dropVersion(id, v string) error {
	if !okName(id) || !reKept.MatchString(v) {
		return errGone
	}
	if err := os.Remove(versionFile(id, v)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return errors.New("Windows wouldn't let me delete that version")
	}
	return nil
}
