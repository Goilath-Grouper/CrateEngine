//go:build !windows

package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

// only for running the tests: the app itself is for Windows
func documentsDir() string            { h, _ := os.UserHomeDir(); return filepath.Join(h, "Documents") }
func hideWindow(*exec.Cmd)            {}
func openURL(u string)                {}
func openFolder(p string)             {}
func showFile(p string)               {}
func fatal(m string)                  { fmt.Fprintln(os.Stderr, m); os.Exit(1) }
func seal(b []byte) ([]byte, error)   { return b, nil }
func unseal(b []byte) ([]byte, error) { return b, nil }

type window struct{}

func runWindow(title, url, data string, big bool, closing func()) bool {
	fmt.Println(url)
	return false
}
func windowFull()                    {}
func windowClose()                   {}
func windowShow(Show)                {}
func windowScreens() Screens         { return Screens{} }
func windowTitle(string)             {}
func edgeOrNothing(string)           {}
func holdName(string)                {}
func setIcon(string, [][]byte) error { return errors.New("only on Windows") }
func pickFile(_, _, _ string) string { return os.Getenv("CRATE_PICK") }

func memoryGB() (gpu, ram float64) { // the tests say what PC this is
	fmt.Sscanf(os.Getenv("CRATE_MEMORY"), "%f,%f", &gpu, &ram)
	return
}

func signInWindow(ctx context.Context, butler string) *exec.Cmd {
	return exec.CommandContext(ctx, butler, "login")
}
