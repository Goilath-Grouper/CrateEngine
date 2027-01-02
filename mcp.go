package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Chat apps (LM Studio, Claude) build games through this. Their requests go to
// the open editor window, which makes the change where the person can see it.

type remote struct {
	mu   sync.Mutex
	next int
	wait map[int]chan json.RawMessage
}

var far = remote{wait: map[int]chan json.RawMessage{}}

func remoteRoutes(m *http.ServeMux) {
	m.HandleFunc("POST /api/remote", func(w http.ResponseWriter, r *http.Request) { // from the chat tool
		var q json.RawMessage
		if err := body(r, &q); err != nil {
			reply(w, nil, err)
			return
		}
		c := make(chan json.RawMessage, 1)
		far.mu.Lock()
		far.next++
		id := far.next
		far.wait[id] = c
		far.mu.Unlock()
		defer func() { far.mu.Lock(); delete(far.wait, id); far.mu.Unlock() }()
		if events.send("remote", M{"n": id, "q": q}) == 0 {
			reply(w, nil, errors.New("the Crate Engine window isn't ready yet. Try again in a few seconds"))
			return
		}
		select {
		case v := <-c:
			w.Header().Set("Content-Type", "application/json")
			w.Write(v)
		case <-time.After(5 * time.Minute):
			reply(w, nil, errors.New("Crate Engine didn't answer. Is a game playing or a window open in it?"))
		}
	})
	m.HandleFunc("POST /api/remote/done", func(w http.ResponseWriter, r *http.Request) { // from the window
		var q struct {
			N int
			V json.RawMessage
		}
		if body(r, &q) == nil {
			far.mu.Lock()
			if c := far.wait[q.N]; c != nil {
				select {
				case c <- q.V:
				default:
				}
			}
			far.mu.Unlock()
		}
		reply(w, M{"ok": true}, nil)
	})
}

func askWindow(q any) (string, error) {
	try := func() (string, error, bool) {
		var x struct{ Host, Key string }
		b, err := os.ReadFile(filepath.Join(dataDir, "live.json"))
		if err != nil || json.Unmarshal(b, &x) != nil || x.Host == "" {
			return "", nil, false
		}
		j, _ := json.Marshal(q)
		r, _ := http.NewRequest("POST", "http://"+x.Host+"/api/remote", bytes.NewReader(j))
		r.Header.Set("X-Key", x.Key)
		a, err := http.DefaultClient.Do(r)
		if err != nil {
			return "", nil, false
		}
		defer a.Body.Close()
		var o struct{ Text, Error string }
		if json.NewDecoder(a.Body).Decode(&o) != nil {
			return "", errors.New("Crate Engine sent back something I couldn't read"), true
		}
		if o.Error != "" {
			return "", errors.New(o.Error), !strings.Contains(o.Error, "isn't ready yet")
		}
		return o.Text, nil, true
	}
	t, err, ok := try()
	if ok {
		return t, err
	}
	if exe, e := selfPath(); e == nil && os.Getenv("CRATE_URLFILE") == "" { // open the app and wait for it
		exec.Command(exe).Start()
	}
	for i := 0; i < 40; i++ {
		time.Sleep(time.Second)
		if t, err, ok = try(); ok {
			return t, err
		}
	}
	return "", errors.New("Crate Engine isn't open. Ask the user to open it, then try again")
}

func mcpTools() []any {
	str := func(d string) M { return M{"type": "string", "description": d} }
	obj := func(req []string, p M) M { return M{"type": "object", "properties": p, "required": req} }
	scene := str("A scene's name, to go to that scene first. Usual: the one that is open")
	return []any{
		M{"name": "guide", "description": "How games are built in Crate Engine: every object, setting, rule, ability and script command, and the format of changes. Read this before the first change.", "inputSchema": obj([]string{}, M{})},
		M{"name": "list_games", "description": "Lists the user's games, and which one is open.", "inputSchema": obj([]string{}, M{})},
		M{"name": "open_game", "description": "Opens one of the user's games in the editor.", "inputSchema": obj([]string{"name"}, M{"name": str("The game's name")})},
		M{"name": "new_game", "description": "Starts a new game and opens it.", "inputSchema": obj([]string{"name"}, M{"name": str("A name for the game"), "start_from": str("blank, ladder (career), city (traffic and police), race, drag, duel (two players), rally, grudge (story), yard (physics playground), seasons (weather, day and night), stunt, derby, getaway, coins or shootout. Usual: blank")})},
		M{"name": "look", "description": "Describes the open game: the scene's settings and every object with its place, size, rules and script, and the game's other scenes, stories and screens. Look before changing something that exists.", "inputSchema": obj([]string{}, M{"scene": scene, "object": str("Give one object's, story's or screen's name to see all of its settings")})},
		M{"name": "change_game", "description": "Makes changes to the open game, in order. The user sees them happen and can undo them. Call guide first for the format.", "inputSchema": obj([]string{"changes"}, M{"scene": scene, "changes": M{"type": "array", "items": M{"type": "object"}, "description": "A list like [{\"do\":\"add\",\"what\":\"ramp\",\"x\":10,\"z\":0}]"}})},
		M{"name": "test_game", "description": "Plays the game in the background for a few seconds with chosen keys held, and reports where the player got to, script errors and warnings.", "inputSchema": obj([]string{}, M{"scene": scene, "seconds": M{"type": "number"}, "keys": M{"type": "array", "items": M{"type": "string"}, "description": "Keys to hold, such as [\"w\"]"}})},
		M{"name": "play_test", "description": "The computer plays the whole scene three times, as a new, an average and a good player, and reports whether it can be won, whether it's too hard or too easy, where players get stuck, fall or die, and what can't be reached, with positions. Takes one to four minutes.", "inputSchema": obj([]string{}, M{"scene": scene})},
	}
}

// runMCP speaks the Model Context Protocol over standard input and output.
func runMCP(in io.Reader, out io.Writer) {
	rd := bufio.NewReaderSize(in, 1<<20)
	enc := json.NewEncoder(out)
	enc.SetEscapeHTML(false)
	for {
		line, err := rd.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			var q struct {
				ID     json.RawMessage `json:"id"`
				Method string          `json:"method"`
				Params json.RawMessage `json:"params"`
			}
			if json.Unmarshal(line, &q) != nil {
				enc.Encode(M{"jsonrpc": "2.0", "id": nil, "error": M{"code": -32700, "message": "couldn't read that"}})
			} else if len(q.ID) > 0 {
				if res, e := mcpHandle(q.Method, q.Params); e != nil {
					enc.Encode(M{"jsonrpc": "2.0", "id": q.ID, "error": e})
				} else {
					enc.Encode(M{"jsonrpc": "2.0", "id": q.ID, "result": res})
				}
			}
		}
		if err != nil {
			return
		}
	}
}
func mcpHandle(method string, p json.RawMessage) (any, M) {
	switch method {
	case "initialize":
		var v struct {
			V string `json:"protocolVersion"`
		}
		json.Unmarshal(p, &v)
		if v.V != "2024-11-05" && v.V != "2025-03-26" && v.V != "2025-06-18" {
			v.V = "2025-06-18"
		}
		return M{"protocolVersion": v.V, "capabilities": M{"tools": M{}}, "serverInfo": M{"name": "crate-engine", "version": version},
			"instructions": "Builds 3D games in the user's Crate Engine app. Call guide first, then look, then change_game. Test with test_game before saying it works."}, nil
	case "ping":
		return M{}, nil
	case "tools/list":
		return M{"tools": mcpTools()}, nil
	case "tools/call":
		var c struct {
			Name string         `json:"name"`
			Args map[string]any `json:"arguments"`
		}
		json.Unmarshal(p, &c)
		known := false
		for _, t := range mcpTools() {
			known = known || t.(M)["name"] == c.Name
		}
		t, err := "", fmt.Errorf("unknown tool %q", c.Name)
		if known {
			t, err = askWindow(M{"tool": c.Name, "args": c.Args})
		}
		if err != nil {
			t = err.Error()
		}
		return M{"content": []any{M{"type": "text", "text": t}}, "isError": err != nil}, nil
	}
	return nil, M{"code": -32601, "message": "not supported: " + method}
}
