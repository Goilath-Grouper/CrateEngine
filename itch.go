package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Sends finished games to itch.io with butler, itch.io's own upload tool.
type ItchState struct {
	Busy   bool    `json:"busy"`
	Step   string  `json:"step"`
	Pct    float64 `json:"pct"` // -1 = unknown
	Err    string  `json:"err"`
	Done   string  `json:"done"` // the page it went to
	Signed bool    `json:"signed"`
	Tool   bool    `json:"tool"`
}
type Itch struct {
	mu     sync.Mutex
	st     ItchState
	cancel context.CancelFunc
}

var itch Itch
var butlerURL = "https://broth.itch.zone/butler/windows-amd64/LATEST/archive/default"

func butlerPath() string {
	if p := os.Getenv("CRATE_BUTLER"); p != "" { // for tests
		return p
	}
	return filepath.Join(dataDir, "butler", "butler.exe")
}
func itchCreds() string { // where butler keeps its sign-in. Other apps that use butler share it
	if p := os.Getenv("CRATE_ITCH_CREDS"); p != "" {
		return p
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, ".config", "itch", "butler_creds")
}
func there(p string) bool { s, err := os.Stat(p); return err == nil && !s.IsDir() && s.Size() > 0 }
func (i *Itch) get() ItchState {
	i.mu.Lock()
	defer i.mu.Unlock()
	s := i.st
	s.Signed, s.Tool = there(itchCreds()), there(butlerPath())
	return s
}
func (i *Itch) set(f func(*ItchState)) { i.mu.Lock(); f(&i.st); i.mu.Unlock() }

// do runs one job at a time and remembers how it went.
func (i *Itch) do(step string, f func(context.Context) (string, error)) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.st.Busy {
		return errors.New("something is already on its way to itch.io")
	}
	ctx, c := context.WithCancel(context.Background())
	i.cancel, i.st = c, ItchState{Busy: true, Step: step, Pct: -1}
	go func() {
		defer c()
		done, err := f(ctx)
		i.set(func(s *ItchState) {
			s.Busy, s.Step, s.Done = false, "", done
			if err != nil && ctx.Err() == nil {
				s.Err = err.Error()
			}
		})
	}()
	return nil
}
func (i *Itch) stop() {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.cancel != nil {
		i.cancel()
	}
}

// fetch gets butler from itch.io, the first time it is needed.
func (i *Itch) fetch(ctx context.Context) error {
	if there(butlerPath()) {
		return nil
	}
	i.set(func(s *ItchState) { s.Step, s.Pct = "Getting itch.io's upload tool", -1 })
	q, err := http.NewRequestWithContext(ctx, "GET", butlerURL, nil)
	if err != nil {
		return err
	}
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		return errors.New("itch.io's upload tool couldn't be downloaded. Check your internet connection and try again")
	}
	defer r.Body.Close()
	b, err := io.ReadAll(io.LimitReader(r.Body, 200<<20))
	if err != nil || r.StatusCode != 200 {
		return errors.New("itch.io's upload tool couldn't be downloaded. Try again later")
	}
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		return errors.New("itch.io's upload tool arrived damaged. Try again")
	}
	dir := filepath.Dir(butlerPath())
	var last *zip.File
	put := func(f *zip.File) error {
		x, err := f.Open()
		if err != nil {
			return err
		}
		defer x.Close()
		b, err := io.ReadAll(x)
		if err != nil {
			return err
		}
		return writeFile(filepath.Join(dir, filepath.Base(f.Name)), b)
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	for _, f := range z.File {
		n := strings.ToLower(filepath.Base(f.Name))
		if n == "butler.exe" {
			last = f // goes in at the end, so a half-finished copy never looks finished
		} else if strings.HasSuffix(n, ".dll") {
			if err := put(f); err != nil {
				return err
			}
		}
	}
	if last == nil {
		return errors.New("itch.io's upload tool came without its program. Try again later")
	}
	return put(last)
}

// login opens butler's own sign-in, which shows itch.io in the browser. Crate Engine never sees the password.
func (i *Itch) login() error {
	return i.do("Getting itch.io ready", func(ctx context.Context) (string, error) {
		if err := i.fetch(ctx); err != nil {
			return "", err
		}
		i.set(func(s *ItchState) { s.Step = "Finish signing in on the itch.io page that just opened" })
		c := signInWindow(ctx, butlerPath())
		if err := c.Start(); err != nil {
			return "", errors.New("the sign-in couldn't be opened. " + err.Error())
		}
		gone := make(chan bool, 1)
		go func() { c.Wait(); gone <- true }()
		for n := 0; n < 600; n++ {
			if there(itchCreds()) {
				return "", nil
			}
			select {
			case <-ctx.Done():
				return "", ctx.Err()
			case <-gone:
				time.Sleep(500 * time.Millisecond)
				if there(itchCreds()) {
					return "", nil
				}
				return "", errors.New("the sign-in was closed before it was finished. Try again")
			case <-time.After(time.Second):
			}
		}
		return "", errors.New("the sign-in took too long. Try again")
	})
}

var rePage = regexp.MustCompile(`(?i)^(?:https?://)?([a-z0-9][a-z0-9_-]{0,62})\.itch\.io/([a-z0-9][a-z0-9_-]{0,99})/?(?:[?#].*)?$`)
var reSlug = regexp.MustCompile(`(?i)^([a-z0-9][a-z0-9_-]{0,62})/([a-z0-9][a-z0-9_-]{0,99})$`)

// itchPage gives "name/game" from a page's address.
func itchPage(s string) string {
	s = strings.TrimSpace(s)
	m := rePage.FindStringSubmatch(s)
	if m == nil {
		m = reSlug.FindStringSubmatch(s)
	}
	if m == nil || strings.EqualFold(m[1], "www") {
		return ""
	}
	return strings.ToLower(m[1] + "/" + m[2])
}
func itchAddress(p string) string {
	a, b, _ := strings.Cut(p, "/")
	return "https://" + a + ".itch.io/" + b
}

var reVersion = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z.+_-]{0,30}$`)

// send makes the chosen versions of a game and uploads them. itch.io only takes what changed since the last time.
func (i *Itch) send(id, page, version string, win, web bool, models, icon []string) error {
	p := itchPage(page)
	switch {
	case p == "":
		return errors.New("paste the address of the game's page, like https://yourname.itch.io/your-game")
	case !win && !web:
		return errors.New("tick at least one version to send")
	case version != "" && !reVersion.MatchString(version):
		return errors.New("the version can have letters, numbers and dots, like 1.0.2")
	case !there(itchCreds()):
		return errors.New("sign in to itch.io first")
	}
	return i.do("Getting itch.io ready", func(ctx context.Context) (string, error) {
		if err := i.fetch(ctx); err != nil {
			return "", err
		}
		if web {
			i.set(func(s *ItchState) { s.Step, s.Pct = "Making the web version", -1 })
			f, err := exportWeb(id, models)
			if err != nil {
				return "", err
			}
			if err := i.push(ctx, f, p, "web", version, "Sending the web version"); err != nil {
				return "", err
			}
		}
		if win {
			i.set(func(s *ItchState) { s.Step, s.Pct = "Making the Windows version", -1 })
			f, err := exportGame(id, icon)
			if err != nil {
				return "", err
			}
			dir, err := os.MkdirTemp(dataDir, "itch-") // butler sends whole folders
			if err != nil {
				return "", err
			}
			defer os.RemoveAll(dir)
			b, err := os.ReadFile(f)
			if err == nil {
				err = os.WriteFile(filepath.Join(dir, filepath.Base(f)), b, 0755)
			}
			if err != nil {
				return "", err
			}
			if err := i.push(ctx, dir, p, "windows", version, "Sending the Windows version"); err != nil {
				return "", err
			}
		}
		return itchAddress(p), nil
	})
}
func (i *Itch) push(ctx context.Context, what, page, channel, version, say string) error {
	i.set(func(s *ItchState) { s.Step, s.Pct = say, -1 })
	a := []string{"push", "--json", "--if-changed"}
	if version != "" {
		a = append(a, "--userversion", version)
	}
	if p := os.Getenv("CRATE_ITCH_CREDS"); p != "" {
		a = append(a, "--identity", p)
	}
	c := exec.CommandContext(ctx, butlerPath(), append(a, what, page+":"+channel)...)
	hideWindow(c)
	pr, pw := io.Pipe()
	c.Stdout, c.Stderr = pw, pw
	if err := c.Start(); err != nil {
		return errors.New("itch.io's upload tool didn't start. " + err.Error())
	}
	done := make(chan error, 1)
	go func() { done <- c.Wait(); pw.Close() }()
	var said []string
	bad := ""
	sc := bufio.NewScanner(pr)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		var m struct {
			Type, Message string
			Progress      float64
		}
		t := strings.TrimSpace(sc.Text())
		if json.Unmarshal([]byte(t), &m) != nil {
			m.Message = t
		}
		if m.Type == "progress" {
			i.set(func(s *ItchState) { s.Pct = min(1, max(0, m.Progress)) * 100 })
			continue
		}
		if m.Message == "" {
			continue
		}
		if m.Type == "error" {
			bad = m.Message
		}
		if said = append(said, m.Message); len(said) > 12 {
			said = said[1:]
		}
	}
	if err := <-done; err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return errors.New(itchWhy(bad, strings.Join(said, "\n"), page))
	}
	return nil
}

// itchWhy puts butler's trouble in plain words.
func itchWhy(bad, all, page string) string {
	s := strings.ToLower(bad + "\n" + all)
	has := func(l ...string) bool {
		for _, x := range l {
			if strings.Contains(s, x) {
				return true
			}
		}
		return false
	}
	switch {
	case has("invalid key", "invalid api key", "401", "no credentials", "authentication", "unauthorized"):
		return "itch.io didn't accept the sign-in. Press Sign out, then sign in again"
	case has("invalid game", "invalid target", "no such game", "404", "403", "forbidden"):
		return "your itch.io account has no game at " + itchAddress(page) + ". Make the page first, or check its address"
	case has("no such host", "timeout", "timed out", "connection"):
		return "itch.io couldn't be reached. Check your internet connection and try again"
	case has("quota", "too large", "limit"):
		return "the game is bigger than itch.io lets this page hold. It said: " + bad
	}
	if bad == "" {
		if l := strings.Split(strings.TrimSpace(all), "\n"); len(l) > 0 {
			bad = l[len(l)-1]
		}
	}
	if len(bad) > 200 {
		bad = bad[:200]
	}
	return fmt.Sprintf("itch.io didn't take the upload. It said: %s", bad)
}
func (i *Itch) logout() error {
	if i.get().Busy {
		return errors.New("wait until the upload is done")
	}
	err := os.Remove(itchCreds())
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
