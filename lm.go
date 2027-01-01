package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

var errAuth = errors.New("LM Studio wants an API token. Paste it in Settings, then press Check")

// authErr says what is wrong with the token.
type authErr struct{ msg string }

func (e authErr) Error() string        { return e.msg }
func (e authErr) Is(target error) bool { return target == errAuth }

// cleanToken takes off what often comes along when a token is copied.
func cleanToken(t string) string {
	t = strings.Trim(strings.TrimSpace(t), "\"'`")
	if len(t) > 7 && strings.EqualFold(t[:7], "bearer ") {
		t = t[7:]
	}
	return strings.Join(strings.Fields(t), "")
}

type LM struct{ S Settings }

func (l LM) do(ctx context.Context, method, path string, body, out any) error {
	var rd io.Reader
	if body != nil {
		var b bytes.Buffer
		e := json.NewEncoder(&b)
		e.SetEscapeHTML(false)
		if err := e.Encode(body); err != nil {
			return err
		}
		rd = &b
	}
	q, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(l.S.LMURL, "/")+path, rd)
	if err != nil {
		return err
	}
	q.Header.Set("Content-Type", "application/json")
	if l.S.LMToken != "" {
		q.Header.Set("Authorization", "Bearer "+l.S.LMToken)
	}
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return offErr{l.S.LMURL, err}
	}
	defer r.Body.Close()
	b, err := io.ReadAll(io.LimitReader(r.Body, 32<<20))
	if err != nil {
		return err
	}
	if r.StatusCode == 401 || r.StatusCode == 403 {
		switch {
		case l.S.LMToken == "":
			return errAuth
		case r.StatusCode == 403:
			return authErr{"LM Studio knows the API token, but the token isn't allowed to do this. In LM Studio, open Developer, Server Settings, Manage Tokens, and give it every permission"}
		}
		return authErr{"LM Studio didn't accept the API token. Copy a new one from Developer, Server Settings, Manage Tokens in LM Studio, then press Check"}
	}
	if r.StatusCode >= 300 {
		var e struct {
			Error any `json:"error"`
		}
		json.Unmarshal(b, &e)
		msg := ""
		switch x := e.Error.(type) {
		case string:
			msg = x
		case map[string]any:
			msg, _ = x["message"].(string)
		}
		if msg == "" {
			msg = strings.TrimSpace(string(b))
		}
		if len(msg) > 300 {
			msg = msg[:300]
		}
		return &lmErr{r.StatusCode, msg}
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(b, out)
}

type offErr struct { // nobody answers there
	at  string
	why error
}

func (e offErr) Error() string { return "LM Studio isn't answering at " + e.at }
func (e offErr) Unwrap() error { return e.why }

type lmErr struct {
	code int
	msg  string
}

func (e *lmErr) Error() string { return fmt.Sprintf("LM Studio said: %s", e.msg) }

type Model struct {
	Key    string `json:"key"`
	Name   string `json:"name"`
	Loaded bool   `json:"loaded"`
	Size   int64  `json:"size"`
	Rec    bool   `json:"rec"`
	inst   string
}
type LMStatus struct {
	Up     bool    `json:"up"`
	Error  string  `json:"error,omitempty"`
	Auth   bool    `json:"auth"` // the token is the trouble
	Models []Model `json:"models"`
	Use    string  `json:"use"` // the model requests will go to
	Ready  bool    `json:"ready"`
	HasRec bool    `json:"has_rec"`
	CLI    bool    `json:"cli"`
	Rec    string  `json:"rec"`
}

func (l LM) status(ctx context.Context) LMStatus {
	gpu, ram := l.here()
	rec := bestOffer(gpu, ram)
	st := LMStatus{Models: []Model{}, CLI: lmsPath() != "", Rec: rec.Name}
	ctx, c := context.WithTimeout(ctx, 4*time.Second)
	defer c()
	var v1 struct {
		Models []struct {
			Type   string `json:"type"`
			Key    string `json:"key"`
			Name   string `json:"display_name"`
			Size   int64  `json:"size_bytes"`
			Loaded []struct {
				ID string `json:"id"`
			} `json:"loaded_instances"`
		} `json:"models"`
	}
	err := l.do(ctx, "GET", "/api/v1/models", nil, &v1)
	if err == nil {
		st.Up = true
		for _, m := range v1.Models {
			if m.Type != "" && m.Type != "llm" {
				continue
			}
			n := m.Name
			if n == "" {
				n = m.Key
			}
			x := Model{Key: m.Key, Name: n, Loaded: len(m.Loaded) > 0, Size: m.Size, Rec: rec.is(m.Key)}
			if x.Loaded {
				x.inst = m.Loaded[0].ID
			}
			st.Models = append(st.Models, x)
		}
	} else {
		var old struct { // older LM Studio, or another OpenAI-style server
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
		}
		if errors.Is(err, errAuth) {
			st.Up, st.Error, st.Auth = true, err.Error(), true
			return st
		}
		if e2 := l.do(ctx, "GET", "/v1/models", nil, &old); e2 != nil {
			return st
		}
		st.Up = true
		for _, m := range old.Data {
			if !strings.Contains(strings.ToLower(m.ID), "embed") {
				st.Models = append(st.Models, Model{Key: m.ID, Name: m.ID, Loaded: true, Rec: rec.is(m.ID), inst: m.ID})
			}
		}
	}
	pick := func(f func(Model) bool) bool {
		for _, m := range st.Models {
			if f(m) {
				st.Use, st.Ready = m.Key, m.Loaded
				return true
			}
		}
		return false
	}
	for _, m := range st.Models {
		st.HasRec = st.HasRec || m.Rec
	}
	_ = pick(func(m Model) bool { return l.S.Model != "" && m.Key == l.S.Model }) ||
		pick(func(m Model) bool { return m.Rec && m.Loaded }) || pick(func(m Model) bool { return m.Loaded }) ||
		pick(func(m Model) bool { return m.Rec }) || pick(func(m Model) bool { return true })
	return st
}
func (s LMStatus) id() string { // what to call the model in a request
	for _, m := range s.Models {
		if m.Key == s.Use && m.inst != "" {
			return m.inst
		}
	}
	return s.Use
}

var reThink = regexp.MustCompile(`(?s)<think>.*?</think>`)

// pullJSON finds the JSON object in a reply, whatever is wrapped round it.
func pullJSON(s string) (map[string]any, bool) {
	s = reThink.ReplaceAllString(s, "")
	for i := 0; i < len(s); i++ {
		if s[i] != '{' {
			continue
		}
		var m map[string]any
		if json.NewDecoder(strings.NewReader(s[i:])).Decode(&m) == nil && len(m) > 0 {
			return m, true
		}
	}
	return nil, false
}

// ask gets one JSON object that follows a schema.
func (l LM) ask(ctx context.Context, model, sys, user, name string, schema map[string]any) (map[string]any, error) {
	type msg struct {
		Role    string `json:"role"`
		Content string `json:"content"`
	}
	var last error
	noEffort := false
	if k := strings.ToLower(model); strings.Contains(k, "qwen3-") && !strings.Contains(k, "coder") {
		user += "\n/no_think" // how this family is told to answer straight away
	}
	for try := 0; try < 3; try++ {
		body := map[string]any{"model": model, "temperature": .4, "max_tokens": 12000, "stream": false,
			"messages":        []msg{{"system", sys}, {"user", user}},
			"response_format": map[string]any{"type": "json_schema", "json_schema": map[string]any{"name": name, "strict": true, "schema": schema}}}
		if !noEffort {
			body["reasoning_effort"] = "none"
			if strings.Contains(strings.ToLower(model), "gpt-oss") {
				body["reasoning_effort"] = "low" // it always thinks a little
			}
		}
		if try == 2 { // last try: plain request with the schema written out
			sj, _ := json.Marshal(schema)
			delete(body, "response_format")
			body["messages"] = []msg{{"system", sys + "\nReply with only one JSON object that follows this JSON schema:\n" + string(sj)}, {"user", user}}
		}
		var r struct {
			Choices []struct {
				Finish  string `json:"finish_reason"`
				Message struct {
					Content   string `json:"content"`
					Reasoning string `json:"reasoning_content"`
					Alt       string `json:"reasoning"`
				} `json:"message"`
			} `json:"choices"`
		}
		err := l.do(ctx, "POST", "/v1/chat/completions", body, &r)
		if err != nil {
			var e *lmErr
			if !errors.As(err, &e) {
				return nil, err
			}
			noEffort = true // some models refuse that option
			last = err
			continue
		}
		if len(r.Choices) == 0 {
			last = errors.New("the model sent back an empty answer")
			continue
		}
		m := r.Choices[0].Message
		// LM Studio sometimes files the answer under "reasoning"
		for _, t := range []string{m.Content, m.Reasoning, m.Alt} {
			if v, ok := pullJSON(t); ok {
				return v, nil
			}
		}
		last = errors.New("the model's answer wasn't usable")
		if r.Choices[0].Finish == "length" {
			last = errors.New("the model ran out of room before it finished. Try a shorter request, or load the model with a longer context")
		}
	}
	return nil, last
}

var errOffline = errors.New("LM Studio isn't running")
var errNoModel = errors.New("LM Studio has no model yet")

// ---- setup ----
func lmsPath() string {
	h, _ := os.UserHomeDir()
	for _, p := range []string{filepath.Join(h, ".lmstudio", "bin", "lms.exe"), filepath.Join(h, ".lmstudio", "bin", "lms"), filepath.Join(h, ".cache", "lm-studio", "bin", "lms.exe")} {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	if p, err := exec.LookPath("lms"); err == nil {
		return p
	}
	return ""
}
func (l LM) load(ctx context.Context, key string) error {
	err := l.do(ctx, "POST", "/api/v1/models/load", map[string]any{"model": key, "context_length": 16384}, nil)
	var e *lmErr
	if errors.As(err, &e) && e.code == 404 {
		return nil // older versions load the model on the first request
	}
	return err
}

type Setup struct {
	mu     sync.Mutex
	cancel context.CancelFunc
	St     SetupState
}
type SetupState struct {
	Busy bool    `json:"busy"`
	Step string  `json:"step"`
	Pct  float64 `json:"pct"` // -1 = unknown
	Err  string  `json:"err"`
	Need string  `json:"need"` // install = LM Studio itself is missing
	Done bool    `json:"done"`
	link bool    // the trouble was the connection, so it goes away when that works
}

var setup Setup

func (s *Setup) get() SetupState { s.mu.Lock(); defer s.mu.Unlock(); return s.St }
func (s *Setup) set(f func(*SetupState)) {
	s.mu.Lock()
	f(&s.St)
	s.mu.Unlock()
}
func (s *Setup) forget(all bool) { // drops an error that no longer holds
	s.set(func(t *SetupState) {
		if !t.Busy && (all || t.link) {
			t.Err, t.link = "", false
		}
	})
}
func (s *Setup) start(l LM, o Offer, quant string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.St.Busy {
		return
	}
	ctx, c := context.WithCancel(context.Background())
	s.cancel = c
	s.St = SetupState{Busy: true, Step: "Looking for LM Studio", Pct: -1}
	go func() {
		err := s.run(ctx, l, o, quant)
		s.set(func(t *SetupState) {
			t.Busy = false
			if err != nil {
				var off offErr
				t.Err, t.link = err.Error(), errors.Is(err, errAuth) || errors.As(err, &off) || t.link
				if ctx.Err() != nil {
					t.Err = ""
					t.Step = ""
				}
			} else {
				t.Done, t.Step, t.Pct = true, o.Name+" is ready", 100
			}
		})
	}()
}
func (s *Setup) run(ctx context.Context, l LM, o Offer, quant string) error {
	st := l.status(ctx)
	if !st.Up {
		s.set(func(t *SetupState) { t.link = true })
		if !l.mine() {
			return errors.New("nothing answers at " + l.S.LMURL + ". On that PC, open LM Studio, turn on the server in its Developer tab, and turn on Serve on Local Network")
		}
		p := lmsPath()
		if p == "" {
			s.set(func(t *SetupState) { t.Need = "install" })
			return errors.New("LM Studio isn't on this PC yet. Install it, open it once, then try again")
		}
		s.set(func(t *SetupState) { t.Step = "Starting LM Studio's server" })
		c := exec.CommandContext(ctx, p, "server", "start", "--port", portOf(l.S.LMURL))
		hideWindow(c)
		out, err := c.CombinedOutput()
		for i := 0; i < 20 && !st.Up; i++ {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Second):
			}
			st = l.status(ctx)
		}
		if !st.Up {
			m := strings.TrimSpace(string(out))
			if m == "" && err != nil {
				m = err.Error()
			}
			return fmt.Errorf("couldn't start LM Studio's server. Open LM Studio, turn on the server in its Developer tab, then try again. %s", m)
		}
	}
	s.set(func(t *SetupState) { t.link = st.Auth })
	if st.Error != "" {
		return errors.New(st.Error)
	}
	have := func(st LMStatus) (Model, bool) {
		for _, m := range st.Models {
			if o.is(m.Key) {
				return m, true
			}
		}
		return Model{}, false
	}
	if _, ok := have(st); !ok || quant != "" {
		s.set(func(t *SetupState) { t.Step, t.Pct = "Downloading "+o.Name, 0 })
		type job struct {
			ID    string  `json:"job_id"`
			St    string  `json:"status"`
			Total float64 `json:"total_size_bytes"`
			Got   float64 `json:"downloaded_bytes"`
			Speed float64 `json:"bytes_per_second"`
		}
		var j job
		ask := map[string]any{"model": o.ID}
		if quant != "" {
			ask["quantization"] = quant
		}
		if err := l.do(ctx, "POST", "/api/v1/models/download", ask, &j); err != nil {
			var e *lmErr
			if errors.As(err, &e) && e.code == 404 {
				return errors.New("this LM Studio is too old to download models from here. Update it, or search for \"" + o.Name + "\" inside LM Studio")
			}
			return err
		}
		miss := 0
		for j.St == "downloading" || j.St == "paused" {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Second):
			}
			var n job
			if err := l.do(ctx, "GET", "/api/v1/models/download/status/"+j.ID, nil, &n); err != nil {
				if miss++; miss > 15 {
					return fmt.Errorf("lost touch with the download: %w", err)
				}
				continue
			}
			miss = 0
			n.ID = j.ID
			if n.Total == 0 {
				n.Total = j.Total
			}
			j = n
			s.set(func(t *SetupState) {
				t.Step = "Downloading " + o.Name
				if j.St == "paused" {
					t.Step = "Download paused in LM Studio"
				}
				if j.Total > 0 {
					t.Pct = j.Got / j.Total * 100
					t.Step += fmt.Sprintf(" (%.1f of %.1f GB)", j.Got/1e9, j.Total/1e9)
				}
			})
		}
		if j.St == "failed" {
			return errors.New("LM Studio couldn't finish the download. Check your internet and free disk space, then try again")
		}
	}
	key := ""
	for i := 0; i < 15; i++ {
		st = l.status(ctx)
		if m, ok := have(st); ok {
			key = m.Key
			if m.Loaded {
				return useModel(key)
			}
		}
		if key != "" {
			break
		}
		time.Sleep(time.Second)
	}
	if key == "" {
		return errors.New("the download finished, but LM Studio isn't listing the model. Restart LM Studio and try again")
	}
	s.set(func(t *SetupState) { t.Step, t.Pct = "Loading "+o.Name, -1 })
	if err := l.load(ctx, key); err != nil {
		return err
	}
	return useModel(key)
}
func portOf(u string) string {
	if i := strings.LastIndex(u, ":"); i > 6 {
		return strings.TrimRight(u[i+1:], "/")
	}
	return "1234"
}
func useModel(k string) error { return edit(func(s *Settings) { s.Model = k }) }

// ---- LM Studio's own chat ----
func mcpFile() string {
	if p := os.Getenv("CRATE_MCP"); p != "" {
		return p
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, ".lmstudio", "mcp.json")
}
func chatLinked() bool { return linkedIn(mcpFile()) }
func linkChat() error {
	p := mcpFile()
	if _, e := os.Stat(filepath.Dir(p)); e != nil {
		return errors.New("LM Studio's folder isn't on this PC yet. Install LM Studio and open it once first")
	}
	return linkInto(p, "LM Studio")
}

// Check is how a test of the connection went, one line for each step.
type Check struct {
	OK    bool        `json:"ok"`
	Steps []CheckStep `json:"steps"`
}
type CheckStep struct {
	OK   bool   `json:"ok"`
	Text string `json:"text"`
}

// check tries the address, the token and the model, and says in plain words what is wrong.
func (l LM) check(ctx context.Context) Check {
	c := Check{}
	good := func(f string, a ...any) { c.Steps = append(c.Steps, CheckStep{true, fmt.Sprintf(f, a...)}) }
	bad := func(f string, a ...any) Check {
		c.Steps = append(c.Steps, CheckStep{false, fmt.Sprintf(f, a...)})
		return c
	}
	where := "this PC"
	if !l.mine() {
		where = "the PC at " + strings.TrimPrefix(strings.TrimPrefix(l.S.LMURL, "http://"), "https://")
	}
	t, stop := context.WithTimeout(ctx, 6*time.Second)
	err := l.do(t, "GET", "/v1/models", nil, nil)
	stop()
	var no *net.DNSError
	switch {
	case err == nil || errors.Is(err, errAuth) || errors.As(err, new(*lmErr)):
		good("LM Studio answers on %s", where)
	case errors.As(err, &no):
		return bad("There's no PC called %s on your network. Use its number, such as http://192.168.1.48:1234", no.Name)
	case errors.Is(err, context.DeadlineExceeded) && !l.mine():
		return bad("No answer from %s. Check that it's on, that Serve on Local Network is on in LM Studio's Developer tab, and that Windows Firewall there lets LM Studio through", where)
	case !l.mine():
		return bad("%s is there, but LM Studio isn't listening on it. Open LM Studio on it, start the server in the Developer tab, and turn on Serve on Local Network", strings.ToUpper(where[:1])+where[1:])
	default:
		return bad("LM Studio isn't listening at %s. Open LM Studio and start the server in its Developer tab, and check that the number after the last colon matches", l.S.LMURL)
	}
	if err != nil && errors.Is(err, errAuth) {
		return bad("%s", err)
	}
	if l.S.LMToken != "" {
		good("The API token works")
	}
	st := l.status(ctx)
	if st.Error != "" {
		return bad("%s", st.Error)
	}
	if st.Use == "" {
		return bad("LM Studio has no model yet. Download one from the list below")
	}
	name := st.Use
	for _, m := range st.Models {
		if m.Key == st.Use {
			name = m.Name
		}
	}
	id, err := l.ready(ctx, func(string) {})
	if err != nil {
		return bad("%s couldn't be loaded. %s", name, err)
	}
	began := time.Now()
	t, stop = context.WithTimeout(ctx, 3*time.Minute)
	defer stop()
	var r struct {
		Choices []any `json:"choices"`
	}
	err = l.do(t, "POST", "/v1/chat/completions", map[string]any{"model": id, "max_tokens": 40, "stream": false, "messages": []any{map[string]any{"role": "user", "content": "Reply with the word ready."}}}, &r)
	if err != nil {
		return bad("%s didn't answer. %s", name, err)
	}
	if len(r.Choices) == 0 {
		return bad("%s sent back an empty answer. Load it again in LM Studio, or pick another model", name)
	}
	good("%s answered in %.1f seconds, so Ask AI is ready", name, time.Since(began).Seconds())
	c.OK = true
	return c
}

// ready finds the model to use, loading it if it has to.
func (l LM) ready(ctx context.Context, step func(string)) (string, error) {
	step("Checking LM Studio")
	st := l.status(ctx)
	if st.Error != "" {
		return "", errors.New(st.Error)
	}
	if !st.Up {
		return "", errOffline
	}
	if st.Use == "" {
		return "", errNoModel
	}
	if !st.Ready {
		step("Loading the model (this can take a minute)")
		if err := l.load(ctx, st.Use); err != nil {
			return "", err
		}
		st = l.status(ctx)
	}
	return st.id(), nil
}

// ---- linking to Claude and LM Studio ----
func claudeFiles() []string {
	if p := os.Getenv("CRATE_CLAUDE"); p != "" {
		return []string{p}
	}
	var o []string
	if d := os.Getenv("APPDATA"); d != "" {
		o = append(o, filepath.Join(d, "Claude"))
	}
	if d := os.Getenv("LOCALAPPDATA"); d != "" { // the packaged app keeps its own copy
		g, _ := filepath.Glob(filepath.Join(d, "Packages", "Claude_*", "LocalCache", "Roaming", "Claude"))
		o = append(o, g...)
	}
	var f []string
	for _, d := range o {
		if s, err := os.Stat(d); err == nil && s.IsDir() {
			f = append(f, filepath.Join(d, "claude_desktop_config.json"))
		}
	}
	return f
}
func linkedIn(p string) bool {
	b, err := os.ReadFile(p)
	if err != nil {
		return false
	}
	var d struct {
		S map[string]struct {
			Command string `json:"command"`
		} `json:"mcpServers"`
	}
	json.Unmarshal(bytes.TrimPrefix(b, []byte("\xef\xbb\xbf")), &d)
	exe, _ := os.Executable()
	return d.S["crate-engine"].Command == exe
}
func claudeLinked() bool {
	f := claudeFiles()
	for _, p := range f {
		if !linkedIn(p) {
			return false
		}
	}
	return len(f) > 0
}
func linkInto(p, app string) error {
	doc := map[string]json.RawMessage{}
	b, err := os.ReadFile(p)
	b = bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))
	if err == nil && len(bytes.TrimSpace(b)) > 0 {
		if json.Unmarshal(b, &doc) != nil {
			return fmt.Errorf("%s has a typing mistake in it, so I left it alone. Fix it in %s and try again", p, app)
		}
		if _, e := os.Stat(p + ".before-crate-engine"); e != nil { // keep the first backup
			if e := os.WriteFile(p+".before-crate-engine", b, 0600); e != nil {
				return e
			}
		}
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	srv := map[string]json.RawMessage{}
	if r, ok := doc["mcpServers"]; ok {
		if json.Unmarshal(r, &srv) != nil {
			return fmt.Errorf("the mcpServers part of %s isn't in the usual form, so I left it alone", p)
		}
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	srv["crate-engine"], _ = json.Marshal(map[string]any{"command": exe, "args": []string{"--mcp"}})
	doc["mcpServers"], _ = json.Marshal(srv)
	return writeJSON(p, doc)
}
func linkClaude() error {
	f := claudeFiles()
	if len(f) == 0 {
		return errors.New("I can't find the Claude app on this PC. Install it from claude.ai/download, open it once, then try again. If you use Claude Code, use the command below instead")
	}
	for _, p := range f {
		if err := linkInto(p, "the Claude app"); err != nil {
			return err
		}
	}
	return nil
}
func claudeCodeLine() string {
	exe, _ := os.Executable()
	return `claude mcp add --scope user crate-engine -- "` + exe + `" --mcp`
}
