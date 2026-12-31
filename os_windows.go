package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

var (
	user32 = syscall.NewLazyDLL("user32.dll")
	kern32 = syscall.NewLazyDLL("kernel32.dll")
	ole32  = syscall.NewLazyDLL("ole32.dll")
	advapi = syscall.NewLazyDLL("advapi32.dll")
	dwm    = syscall.NewLazyDLL("dwmapi.dll")
)

func w16(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }
func documentsDir() string {
	id := syscall.GUID{Data1: 0xFDD39AD0, Data2: 0x238F, Data3: 0x46AF, Data4: [8]byte{0xAD, 0xB4, 0x6C, 0x85, 0x48, 0x03, 0x69, 0xC7}}
	var p *uint16
	r, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("SHGetKnownFolderPath").Call(uintptr(unsafe.Pointer(&id)), 0, 0, uintptr(unsafe.Pointer(&p)))
	if r == 0 && p != nil {
		var u []uint16
		for q := unsafe.Pointer(p); *(*uint16)(q) != 0; q = unsafe.Add(q, 2) {
			u = append(u, *(*uint16)(q))
		}
		ole32.NewProc("CoTaskMemFree").Call(uintptr(unsafe.Pointer(p)))
		return syscall.UTF16ToString(u)
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, "Documents")
}

// holdName claims a name in Windows until the app ends.
func holdName(n string) { kern32.NewProc("CreateMutexW").Call(0, 0, uintptr(unsafe.Pointer(w16(n)))) }
func hideWindow(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
func testing_() bool { return os.Getenv("CRATE_URLFILE") != "" }
func openURL(u string) {
	if !testing_() {
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	}
}
func openFolder(p string) {
	if !testing_() {
		exec.Command("explorer.exe", p).Start()
	}
}
func showFile(p string) { // opens the folder with the file picked out
	if !testing_() {
		c := exec.Command("explorer.exe")
		c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe /select,"` + p + `"`}
		c.Start()
	}
}
func fatal(msg string) {
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(w16(msg))), uintptr(unsafe.Pointer(w16("Crate Engine"))), 0x10)
	os.Exit(1)
}

type winBlob struct {
	n uint32
	p *byte
}

// crypt has Windows lock or unlock something for this Windows account only.
func crypt(proc string, b []byte) ([]byte, error) {
	if len(b) == 0 {
		return nil, syscall.EINVAL
	}
	in, out := winBlob{uint32(len(b)), &b[0]}, winBlob{}
	r, _, err := syscall.NewLazyDLL("crypt32.dll").NewProc(proc).Call(uintptr(unsafe.Pointer(&in)), 0, 0, 0, 0, 1, uintptr(unsafe.Pointer(&out)))
	if r == 0 {
		return nil, err
	}
	o := append([]byte(nil), unsafe.Slice(out.p, out.n)...)
	kern32.NewProc("LocalFree").Call(uintptr(unsafe.Pointer(out.p)))
	return o, nil
}
func seal(b []byte) ([]byte, error)   { return crypt("CryptProtectData", b) }
func unseal(b []byte) ([]byte, error) { return crypt("CryptUnprotectData", b) }

// edgeOrNothing is the backup for when the built-in view can't start: Edge without its toolbars.
func edgeOrNothing(url string) {
	for _, e := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		b := os.Getenv(e)
		if b == "" {
			continue
		}
		for _, p := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			f := filepath.Join(b, p)
			if _, err := os.Stat(f); err == nil && exec.Command(f, "--app="+url, "--window-size=1600,950").Start() == nil {
				return
			}
		}
	}
	openURL(url)
}
