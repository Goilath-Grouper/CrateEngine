package main

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Everything a game produces goes in one folder with its name, sorted by kind.
const outWin, outWeb, outCrate, outShots, outSounds = "Windows", "Web", "Crate file", "Photos and videos", "Sounds"

func outRoot() string { return filepath.Join(homeDir, "Finished games") }
func outDir(id, kind string) (string, error) {
	if !okName(id) {
		return "", errGone
	}
	d := filepath.Join(outRoot(), id, kind)
	if err := os.MkdirAll(d, 0755); err != nil {
		return "", errors.New("Windows wouldn't let me make the folder " + d)
	}
	return d, nil
}

const aboutFolders = `WHAT IS IN HERE

Projects           Your games while you work on them. Crate Engine saves here.
Finished games     What you made from them, one folder for each game:
    Windows            the .exe to give to people
    Web                the .zip for itch.io and other websites
    Crate file         the game for someone else with Crate Engine
    Photos and videos  what you took in replays and photo mode
    Sounds             .wav files from the sound maker
Pieces             Things you saved to use in other games
Pieces to share    .zip files of pieces, ready to post online
Deleted games      Games and pieces you deleted, in case you want them back

You can copy or delete anything in Finished games. Your projects stay.
`

// tidyFolders moves files from before version 1.6 to where they belong now. It never deletes or replaces anything.
func tidyFolders() {
	p := filepath.Join(homeDir, "About these folders.txt")
	if b, _ := os.ReadFile(p); string(b) != strings.ReplaceAll(aboutFolders, "\n", "\r\n") {
		writeFile(p, []byte(strings.ReplaceAll(aboutFolders, "\n", "\r\n")))
	}
	move := func(from, id, kind, name string) {
		if d, err := outDir(id, kind); err == nil {
			if to := filepath.Join(d, name); !exists(to) {
				os.Rename(from, to)
			}
		}
	}
	files := func(d string) (l []string) {
		es, _ := os.ReadDir(d)
		for _, e := range es {
			if e.Type().IsRegular() {
				l = append(l, e.Name())
			}
		}
		return
	}
	root, shared, shots := outRoot(), filepath.Join(homeDir, "Shared"), filepath.Join(homeDir, "Photos and videos")
	for _, n := range files(root) {
		if s, ok := strings.CutSuffix(n, " web.zip"); ok {
			move(filepath.Join(root, n), s, outWeb, n)
		} else if s, ok := strings.CutSuffix(n, ".exe"); ok {
			move(filepath.Join(root, n), s, outWin, n)
		}
	}
	for _, n := range files(shared) {
		if s, ok := strings.CutSuffix(n, ".crate"); ok {
			move(filepath.Join(shared, n), s, outCrate, n)
		}
	}
	if l := files(shots); len(l) > 0 { // these start with the name of their game
		names := map[string]string{}
		for _, g := range listProjects() {
			names[strings.ToLower(g.Name)], names[strings.ToLower(g.ID)] = g.ID, g.ID
		}
		es, _ := os.ReadDir(root)
		for _, e := range es {
			if e.IsDir() && names[strings.ToLower(e.Name())] == "" {
				names[strings.ToLower(e.Name())] = e.Name()
			}
		}
		var by []string
		for n := range names {
			by = append(by, n)
		}
		sort.Slice(by, func(i, j int) bool { return len(by[i]) > len(by[j]) }) // "Race 2" before "Race"
		for _, n := range l {
			for _, g := range by {
				if strings.HasPrefix(strings.ToLower(n), g+" ") {
					move(filepath.Join(shots, n), names[g], outShots, n[len(g)+1:])
					break
				}
			}
		}
	}
	os.Remove(shared) // these only go when they are empty
	os.Remove(shots)
}
func exists(p string) bool { _, err := os.Lstat(p); return err == nil }
