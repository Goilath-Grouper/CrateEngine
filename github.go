package main

import (
	"context"
	"crypto/sha256"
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

// Signs in to GitHub with a one-time code, so updates can come from a private
// repository. The sign-in belongs to the user's own GitHub app, which can only
// read this one repository.

const makeApp = "https://github.com/settings/apps/new?name=CrateEngine-updates-Goilath&url=https://github.com/" + repo + "&public=false&webhook_active=false&contents=read"

type signIn struct {
	Client  string `json:"client"`
	Access  string `json:"access"`
	Refresh string `json:"refresh"`
	Until   int64  `json:"until"` // unix seconds, 0 for never
}
type GitHubState struct {
	Signed bool   `json:"signed"`
	Client string `json:"client"`
	Code   string `json:"code"` // to type at github.com while signing in
	Page   string `json:"page"`
	Err    string `json:"err"`
}
type github struct {
	mu   sync.Mutex // guards the fields below
	code string
	err  string
	stop context.CancelFunc
	tok  sync.Mutex // guards the saved sign-in and its renewal
}

var gh github

var errSignedOut = errors.New("your GitHub sign-in ran out. Sign in again")
var errNoGitHub = errors.New("couldn't reach GitHub. Check your internet connection")

func ghWeb() string {
	if b := os.Getenv("CRATE_GITHUB"); b != "" { // for tests
		return b
	}
	return "https://github.com"
}
func ghAPI() string {
	if b := os.Getenv("CRATE_GITHUB"); b != "" {
		return b
	}
	return "https://api.github.com"
}
func ghPage() string { return "https://github.com/login/device" }

// Only the PC that made a sign-in can read it, so a portable copy keeps one for each.
func signFile() string {
	if portable {
		s := sha256.Sum256([]byte(strings.ToLower(os.Getenv("COMPUTERNAME") + "/" + os.Getenv("USERNAME"))))
		return filepath.Join(dataDir, fmt.Sprintf("github-%x.dat", s[:6]))
	}
	return filepath.Join(dataDir, "github.dat")
}

// Windows encrypts the saved sign-in for this person on this PC.
func loadSign() *signIn {
	b, err := os.ReadFile(signFile())
	if err != nil {
		return nil
	}
	if b, err = unseal(b); err != nil {
		return nil
	}
	var s signIn
	if json.Unmarshal(b, &s) != nil || s.Access == "" {
		return nil
	}
	return &s
}
func saveSign(s signIn) error {
	b, _ := json.Marshal(s)
	b, err := seal(b)
	if err == nil {
		err = writeFile(signFile(), b)
	}
	if err != nil {
		return errors.New("couldn't save the sign-in on this PC")
	}
	return nil
}

func (g *github) get() GitHubState {
	s := GitHubState{Client: settings().GitHubApp, Page: ghPage()}
	if _, err := os.Stat(signFile()); err == nil {
		s.Signed = true
	}
	g.mu.Lock()
	s.Code, s.Err = g.code, g.err
	g.mu.Unlock()
	return s
}

// no redirects by itself, so the sign-in never travels to another server
var ghClient = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

type tokenReply struct {
	Access     string `json:"access_token"`
	Refresh    string `json:"refresh_token"`
	Expires    int64  `json:"expires_in"`
	Error      string `json:"error"`
	Interval   int    `json:"interval"`
	DeviceCode string `json:"device_code"`
	UserCode   string `json:"user_code"`
}

func ghForm(ctx context.Context, path string, v url.Values) (tokenReply, error) {
	var t tokenReply
	ctx, c := context.WithTimeout(ctx, 30*time.Second)
	defer c()
	q, err := http.NewRequestWithContext(ctx, "POST", ghWeb()+path, strings.NewReader(v.Encode()))
	if err != nil {
		return t, err
	}
	q.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	q.Header.Set("Accept", "application/json")
	q.Header.Set("User-Agent", "CrateEngine/"+version)
	r, err := ghClient.Do(q)
	if err != nil {
		return t, errNoGitHub
	}
	defer r.Body.Close()
	b, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		return t, errNoGitHub
	}
	bad := json.Unmarshal(b, &t) != nil
	if r.StatusCode == 404 {
		t.Error = "incorrect_client_credentials"
		return t, nil
	}
	if r.StatusCode >= 500 || r.StatusCode == 429 || bad || (r.StatusCode != 200 && t.Error == "") {
		return t, fmt.Errorf("GitHub answered with error %d. Try again later", r.StatusCode)
	}
	return t, nil
}
func whyNot(e string) error {
	switch e {
	case "device_flow_disabled":
		return errors.New("sign-in is off for that app. On its GitHub page, tick Enable Device Flow and save")
	case "access_denied":
		return errors.New("the sign-in was cancelled on GitHub")
	case "expired_token", "token_expired":
		return errors.New("the code ran out of time. Press Sign in for a new one")
	}
	return errors.New("GitHub doesn't know that Client ID. Copy it again from your app's page")
}
func (t tokenReply) keep(client string) error {
	s := signIn{Client: client, Access: t.Access, Refresh: t.Refresh}
	if t.Expires > 0 {
		s.Until = time.Now().Unix() + t.Expires
	}
	return saveSign(s)
}

var reClient = regexp.MustCompile(`^[A-Za-z0-9._]{16,40}$`)

// start asks for a code, opens GitHub, and waits for the person to approve.
func (g *github) start(client string) error {
	client = strings.TrimSpace(client)
	if !reClient.MatchString(client) {
		return errors.New("that doesn't look like a Client ID. It starts with Iv and is on your app's page, near the top")
	}
	g.cancel()
	t, err := ghForm(context.Background(), "/login/device/code", url.Values{"client_id": {client}})
	if err != nil {
		return err
	}
	if t.DeviceCode == "" || t.UserCode == "" {
		return whyNot(t.Error)
	}
	if err := edit(func(s *Settings) { s.GitHubApp = client }); err != nil {
		return err
	}
	life := t.Expires
	if life <= 0 {
		life = 900
	}
	ctx, stop := context.WithTimeout(context.Background(), time.Duration(life)*time.Second)
	g.mu.Lock()
	g.code, g.err, g.stop = t.UserCode, "", stop
	g.mu.Unlock()
	upd.set(func(s *UpdateState) { s.Err = "" })
	go g.wait(ctx, stop, client, t)
	return nil
}
func (g *github) wait(ctx context.Context, stop context.CancelFunc, client string, d tokenReply) {
	defer stop()
	gap := max(d.Interval, 1)
	var err error
	for {
		select {
		case <-ctx.Done():
			if ctx.Err() == context.Canceled {
				return // the person pressed Cancel, or started again
			}
			err = whyNot("expired_token")
		case <-time.After(time.Duration(gap) * time.Second):
			t, e := ghForm(ctx, "/login/oauth/access_token", url.Values{"client_id": {client}, "device_code": {d.DeviceCode}, "grant_type": {"urn:ietf:params:oauth:grant-type:device_code"}})
			if e != nil || t.Error == "authorization_pending" {
				continue // a blip; the code is still good
			}
			if t.Error == "slow_down" {
				gap = max(t.Interval, gap+5)
				continue
			}
			g.mu.Lock() // so a Cancel can't slip in between
			if ctx.Err() == context.Canceled {
				g.mu.Unlock()
				return
			}
			if t.Access == "" {
				err = whyNot(t.Error)
			} else {
				g.tok.Lock()
				err = t.keep(client)
				g.tok.Unlock()
			}
			g.mu.Unlock()
		}
		break
	}
	g.mu.Lock()
	g.code, g.stop = "", nil
	if err != nil {
		g.err = err.Error()
	}
	g.mu.Unlock()
	if err == nil {
		upd.set(func(s *UpdateState) { s.Err = "" })
		upd.check(!settings().NoUpdate)
	}
}
func (g *github) cancel() {
	g.mu.Lock()
	if g.stop != nil {
		g.stop()
	}
	g.code, g.err, g.stop = "", "", nil
	g.mu.Unlock()
}
func (g *github) out() error {
	g.cancel()
	g.tok.Lock()
	defer g.tok.Unlock()
	if err := os.Remove(signFile()); err != nil && !errors.Is(err, os.ErrNotExist) {
		return errors.New("Windows wouldn't let me remove the sign-in. Try again")
	}
	return nil
}

// token gives a working sign-in, renewed when it's about to run out. "" means signed out.
func (g *github) token(ctx context.Context) (string, error) {
	g.tok.Lock()
	defer g.tok.Unlock()
	s := loadSign()
	if s == nil {
		os.Remove(signFile()) // unreadable here, such as after moving to another PC
		return "", nil
	}
	if s.Until == 0 || time.Now().Unix()+300 < s.Until {
		return s.Access, nil
	}
	t, err := ghForm(ctx, "/login/oauth/access_token", url.Values{"client_id": {s.Client}, "grant_type": {"refresh_token"}, "refresh_token": {s.Refresh}})
	if err != nil {
		return "", err // offline; the sign-in may still be fine
	}
	if t.Access == "" {
		os.Remove(signFile())
		return "", errSignedOut
	}
	return t.Access, t.keep(s.Client)
}

func (g *github) ask(ctx context.Context, tok, u, accept string) (*http.Response, error) {
	q, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	q.Header.Set("Accept", accept)
	q.Header.Set("User-Agent", "CrateEngine/"+version)
	if tok != "" {
		q.Header.Set("Authorization", "Bearer "+tok)
	}
	r, err := ghClient.Do(q)
	if err != nil {
		return nil, errNoGitHub
	}
	switch c := r.StatusCode; {
	case c < 400:
		return r, nil
	case c == 401 && tok != "":
		err = errSignedOut
		g.tok.Lock()
		if s := loadSign(); s != nil && s.Access == tok {
			os.Remove(signFile())
		}
		g.tok.Unlock()
	case c == 404 || c == 403 && r.Header.Get("X-RateLimit-Remaining") != "0":
		err = errors.New("your GitHub app can't see Crate Engine's releases. On the app's page on GitHub, open Permissions, set Contents to Read-only and save. Then open Install App and pick CrateEngine")
	default:
		err = fmt.Errorf("GitHub answered with error %d. Try again later", c)
	}
	r.Body.Close()
	return nil, err
}

// asset downloads one file of a release from the private repository.
func (g *github) asset(ctx context.Context, tok, v, name string, w io.Writer, limit int64) error {
	at := "latest"
	if v != "" {
		at = "tags/v" + v
	}
	r, err := g.ask(ctx, tok, ghAPI()+"/repos/"+repo+"/releases/"+at, "application/vnd.github+json")
	if err != nil {
		return err
	}
	var d struct{ Assets []struct{ Name, URL string } }
	err = json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&d)
	r.Body.Close()
	if err != nil {
		return errors.New("GitHub's answer was cut off. Try again")
	}
	for _, a := range d.Assets {
		if a.Name != name || !strings.HasPrefix(a.URL, ghAPI()+"/") {
			continue
		}
		if r, err = g.ask(ctx, tok, a.URL, "application/octet-stream"); err != nil {
			return err
		}
		if r.StatusCode >= 300 { // the file sits on a storage server, which gets no sign-in
			to, e := r.Location()
			r.Body.Close()
			if e != nil {
				return errors.New("GitHub didn't say where the download is. Try again later")
			}
			return fetch(ctx, to.String(), w, limit)
		}
		defer r.Body.Close()
		return copyMax(w, r.Body, limit)
	}
	return errors.New("the release on GitHub isn't complete. Try again later")
}

func githubRoutes(m *http.ServeMux) {
	do := func(p string, f func(client string) error) {
		m.HandleFunc("POST /api/github/"+p, func(w http.ResponseWriter, r *http.Request) {
			var q struct{ Client string }
			body(r, &q)
			err := f(q.Client)
			reply(w, gh.get(), err)
		})
	}
	do("start", gh.start)
	do("cancel", func(string) error { gh.cancel(); return nil })
	do("out", func(string) error { return gh.out() })
	do("make", func(string) error { openURL(makeApp); return nil })
	do("page", func(string) error { openURL(ghPage()); return nil })
}
