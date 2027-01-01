package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

type Settings struct {
	LMURL     string  `json:"lm_url"`
	LMToken   string  `json:"lm_token"`
	Model     string  `json:"model"`
	NoUpdate  bool    `json:"no_update"`
	GitHubApp string  `json:"github_app"`
	Quality   string  `json:"quality"`
	Volume    float64 `json:"volume"`
	ShopTab   bool    `json:"shop_tab"`
	ShopExe   string  `json:"shop_exe"`
	UI        string  `json:"ui"` // panel sizes and the like, kept as the editor wrote them
}

var (
	dataDir, homeDir string
	portable         bool
	setMu            sync.Mutex
	set              Settings
)

func initDirs() {
	if d := os.Getenv("CRATE_HOME"); d != "" { // for tests
		dataDir, homeDir = filepath.Join(d, "data"), filepath.Join(d, "home")
	} else {
		c, err := os.UserConfigDir()
		if err != nil {
			c = "."
		}
		dataDir, homeDir = filepath.Join(c, "Crate Engine"), filepath.Join(documentsDir(), "Crate Engine")
	}
	os.MkdirAll(dataDir, 0755)
	os.MkdirAll(projDir(), 0755)
}
func projDir() string { return filepath.Join(homeDir, "Projects") }
func loadSettings() Settings {
	s := Settings{LMURL: "http://localhost:1234", Quality: "high", Volume: .8, ShopTab: true}
	if b, err := os.ReadFile(filepath.Join(dataDir, "settings.json")); err == nil {
		json.Unmarshal(b, &s)
	}
	if s.LMURL == "" {
		s.LMURL = "http://localhost:1234"
	}
	return s
}
func settings() Settings { setMu.Lock(); defer setMu.Unlock(); return set }
func edit(f func(*Settings)) error {
	setMu.Lock()
	defer setMu.Unlock()
	f(&set)
	return writeJSON(filepath.Join(dataDir, "settings.json"), set)
}
func writeJSON(p string, v any) error {
	b, err := json.MarshalIndent(v, "", " ")
	if err != nil {
		return err
	}
	return writeFile(p, b)
}

// writeFile replaces a file in one step, so nothing ever reads half of it.
func writeFile(p string, b []byte) error {
	t := fmt.Sprintf("%s.%d.tmp", p, time.Now().UnixNano())
	if err := os.WriteFile(t, b, 0644); err != nil {
		return err
	}
	if err := os.Rename(t, p); err != nil {
		os.Remove(t)
		return err
	}
	return nil
}

var reBad = regexp.MustCompile(`[^\p{L}\p{N} ._-]+`)

// fileName makes a name safe for Windows folders and files.
func fileName(s, def string) string {
	s = strings.Join(strings.Fields(reBad.ReplaceAllString(s, " ")), " ")
	s = strings.Trim(s, ". ")
	if r := []rune(s); len(r) > 60 {
		s = strings.TrimSpace(string(r[:60]))
	}
	if s == "" {
		s = def
	}
	switch strings.ToUpper(strings.SplitN(s, ".", 2)[0]) { // names Windows keeps for itself
	case "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "LPT1", "LPT2", "LPT3":
		s = "My " + s
	}
	return s
}
func okName(s string) bool {
	return s != "" && s == fileName(s, "") && s != "." && s != ".." && !strings.ContainsAny(s, `/\:`)
}

var errGone = errors.New("that game isn't there any more")
