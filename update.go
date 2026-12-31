package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const repo = "Goilath-Grouper/CrateEngine"

type release struct {
	Version string `json:"version"`
	SHA256  string `json:"sha256"`
	Size    int64  `json:"size"`
	Notes   string `json:"notes"`
}
type UpdateState struct {
	Current string `json:"current"`
	Latest  string `json:"latest"`
	Notes   string `json:"notes"`
	Phase   string `json:"phase"` // "", checking, downloading, ready, installing
	Err     string `json:"err"`
	Checked string `json:"checked"`
	Auto    bool   `json:"auto"`
}
type updater struct {
	mu   sync.Mutex // guards st, file
	work sync.Mutex // one check or download at a time
	st   UpdateState
	file string // the checked download, ready to go in
}

var upd updater

func (u *updater) get() UpdateState {
	u.mu.Lock()
	defer u.mu.Unlock()
	s := u.st
	s.Current, s.Auto = version, !settings().NoUpdate
	return s
}
func (u *updater) set(f func(*UpdateState)) { u.mu.Lock(); f(&u.st); u.mu.Unlock() }

func feed(name, v string) string {
	b := os.Getenv("CRATE_FEED") // for tests
	if b == "" {
		b = "https://github.com/" + repo + "/releases"
	}
	if v == "" {
		return b + "/latest/download/" + name
	}
	return b + "/download/v" + v + "/" + name
}

var reVer = regexp.MustCompile(`^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$`)

func newer(a, b string) bool { // a is newer than b
	x, y := reVer.FindStringSubmatch(a), reVer.FindStringSubmatch(b)
	if x == nil || y == nil {
		return false
	}
	for i := 1; i < 4; i++ {
		p, _ := strconv.Atoi(x[i])
		q, _ := strconv.Atoi(y[i])
		if p != q {
			return p > q
		}
	}
	return false
}
func fetch(ctx context.Context, url string, w io.Writer, max int64) error {
	q, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return err
	}
	q.Header.Set("User-Agent", "CrateEngine/"+version)
	q.Header.Set("Cache-Control", "no-cache")
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		return errors.New("couldn't reach GitHub. Check your internet connection")
	}
	defer r.Body.Close()
	if r.StatusCode == 404 {
		return errNoRelease
	}
	if r.StatusCode != 200 {
		return fmt.Errorf("GitHub answered with error %d. Try again later", r.StatusCode)
	}
	return copyMax(w, r.Body, max)
}
func copyMax(w io.Writer, r io.Reader, max int64) error {
	n, err := io.Copy(w, io.LimitReader(r, max+1))
	if err != nil {
		return errors.New("the download was cut off. Try again")
	}
	if n > max {
		return errors.New("the download was bigger than it should be, so I threw it away")
	}
	return nil
}

var errNoRelease = errors.New("Crate Engine's GitHub page is private. Sign in to GitHub below to get updates")

// from gets one file of a release: with the sign-in if there is one, or else
// from the public page.
func from(ctx context.Context, name, v string, w io.Writer, max int64) error {
	t, err := gh.token(ctx)
	if err != nil {
		return err
	}
	if t != "" {
		return gh.asset(ctx, t, v, name, w, max)
	}
	return fetch(ctx, feed(name, v), w, max)
}

// check looks for a newer version and, if wanted, downloads and tests it.
func (u *updater) check(download bool) {
	if !u.work.TryLock() {
		return
	}
	defer u.work.Unlock()
	if u.get().Phase == "ready" || u.get().Phase == "installing" {
		return
	}
	u.set(func(s *UpdateState) { s.Phase, s.Err = "checking", "" })
	err := u.run(download)
	u.set(func(s *UpdateState) {
		s.Checked = time.Now().Format(time.RFC3339)
		if err != nil {
			s.Err = err.Error()
		}
		if s.Phase != "ready" {
			s.Phase = ""
		}
	})
}
func (u *updater) run(download bool) error {
	ctx, c := context.WithTimeout(context.Background(), 15*time.Minute)
	defer c()
	var b strings.Builder
	if err := from(ctx, "latest.json", "", &b, 1<<20); err != nil {
		return err
	}
	var r release
	if json.Unmarshal([]byte(b.String()), &r) != nil || !reVer.MatchString(r.Version) || len(r.SHA256) != 64 || r.Size <= 0 || r.Size > 300<<20 {
		return errors.New("the release on GitHub isn't complete. Try again later")
	}
	if !newer(r.Version, version) {
		u.set(func(s *UpdateState) { s.Latest, s.Notes = version, "" })
		return nil
	}
	u.set(func(s *UpdateState) { s.Latest, s.Notes = r.Version, r.Notes })
	if !download {
		return nil
	}
	u.set(func(s *UpdateState) { s.Phase = "downloading" })
	exe, err := selfPath()
	if err != nil {
		return err
	}
	// next to the app, so putting it in place is a simple rename
	tmp := filepath.Join(filepath.Dir(exe), "CrateEngine-update.exe")
	os.Remove(tmp)
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
	if err != nil {
		return fmt.Errorf("Windows won't let me write to %s. Move Crate Engine to a normal folder, such as Documents", filepath.Dir(exe))
	}
	h := sha256.New()
	err = from(ctx, "CrateEngine.exe", r.Version, io.MultiWriter(f, h), r.Size)
	if e := f.Close(); err == nil && e != nil {
		err = e
	}
	if err == nil && !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), r.SHA256) {
		err = errors.New("the download didn't match what was published, so I threw it away. Try again")
	}
	if err == nil { // make sure it starts before trusting it
		cx, cc := context.WithTimeout(ctx, 40*time.Second)
		k := exec.CommandContext(cx, tmp, "--version")
		hideWindow(k)
		out, e := k.Output()
		cc()
		if e != nil || strings.TrimSpace(string(out)) != r.Version {
			err = errors.New("the new version wouldn't start on this PC, so I kept the one you have")
		}
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	u.mu.Lock()
	u.file, u.st.Phase = tmp, "ready"
	u.mu.Unlock()
	return nil
}
func selfPath() (string, error) {
	p, err := os.Executable()
	if err != nil {
		return "", err
	}
	if q, err := filepath.EvalSymlinks(p); err == nil {
		p = q
	}
	return p, nil
}

// swap puts the new version where the old one is. Windows lets a running
// program be renamed, so the old one steps aside and is cleared out later.
func (u *updater) swap() (string, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.file == "" {
		return "", errors.New("there's no update ready")
	}
	exe, err := selfPath()
	if err != nil {
		return "", err
	}
	old := filepath.Join(filepath.Dir(exe), fmt.Sprintf("CrateEngine-old-%d.exe", time.Now().UnixNano()))
	if err := os.Rename(exe, old); err != nil {
		return "", errors.New("Windows wouldn't let me replace the app. Close other copies of Crate Engine and try again")
	}
	if err := os.Rename(u.file, exe); err != nil {
		if e := os.Rename(old, exe); e != nil {
			return "", fmt.Errorf("the update stopped halfway. Rename %s back to %s", filepath.Base(old), filepath.Base(exe))
		}
		return "", errors.New("Windows wouldn't let me put the new version in place. The old one is still there")
	}
	u.file = ""
	u.st.Phase = "installing"
	return exe, nil
}

// tidy removes what earlier updates left behind.
func tidy() {
	exe, err := selfPath()
	if err != nil {
		return
	}
	for i := 0; i < 10; i++ {
		left := 0
		fs, _ := filepath.Glob(filepath.Join(filepath.Dir(exe), "CrateEngine-old-*.exe"))
		for _, f := range fs {
			if os.Remove(f) != nil {
				left++ // still running, perhaps as a chat tool
			}
		}
		if left == 0 {
			return
		}
		time.Sleep(3 * time.Second)
	}
}

// restart installs the update and starts it on the same address, so the
// window that is open carries on with the new version.
func (u *updater) restart() error {
	exe, err := u.swap()
	if err != nil {
		return err
	}
	c := exec.Command(exe)
	c.Env = append(os.Environ(), "CRATE_TAKEOVER="+myHost+" "+token)
	if err := c.Start(); err != nil {
		return errors.New("the new version is installed. Close Crate Engine and open it again")
	}
	go func() { time.Sleep(700 * time.Millisecond); quit <- true }()
	return nil
}

// background keeps the app up to date by itself, unless that's turned off.
func (u *updater) background() {
	time.Sleep(4 * time.Second)
	for {
		if !settings().NoUpdate {
			u.check(true)
		}
		time.Sleep(4 * time.Hour)
	}
}
