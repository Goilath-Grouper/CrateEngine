package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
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

// setIcon swaps the icon inside a program that isn't running.
func setIcon(p string, pics [][]byte) error {
	h, _, e := kern32.NewProc("BeginUpdateResourceW").Call(uintptr(unsafe.Pointer(w16(p))), 0)
	if h == 0 {
		return e
	}
	put, lang := kern32.NewProc("UpdateResourceW"), uintptr(1033)
	dir := []byte{0, 0, 1, 0, byte(len(pics)), 0}
	ok := true
	for i, b := range pics {
		c, err := png.DecodeConfig(bytes.NewReader(b))
		if err != nil {
			ok = false
			break
		}
		id := 101 + i
		dir = append(dir, byte(c.Width), byte(c.Height), 0, 0, 1, 0, 32, 0)
		dir = binary.LittleEndian.AppendUint32(dir, uint32(len(b)))
		dir = binary.LittleEndian.AppendUint16(dir, uint16(id))
		r, _, _ := put.Call(h, 3, uintptr(id), lang, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
		ok = ok && r != 0
	}
	r, _, _ := put.Call(h, 14, 1, lang, uintptr(unsafe.Pointer(&dir[0])), uintptr(len(dir)))
	drop := uintptr(0)
	if r == 0 || !ok {
		drop = 1
	}
	if r, _, e := kern32.NewProc("EndUpdateResourceW").Call(h, drop); r == 0 || drop == 1 {
		return e
	}
	return nil
}

// pickFile asks the user to point at a file, in Windows' own window.
func pickFile(title, kind, pattern string) string {
	if testing_() {
		return os.Getenv("CRATE_PICK")
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	type ofn struct {
		size                   uint32
		owner, inst            uintptr
		filter, custom         *uint16
		maxCustom, filterIndex uint32
		file                   *uint16
		maxFile                uint32
		fileTitle              *uint16
		maxFileTitle           uint32
		dir, title             *uint16
		flags                  uint32
		fileOffset, extOffset  uint16
		defExt                 *uint16
		data, hook             uintptr
		template               *uint16
		reserved               uintptr
		reserved2, flagsEx     uint32
	}
	buf := make([]uint16, 4096)
	f := append(append(syscall.StringToUTF16(kind), syscall.StringToUTF16(pattern)...), 0)
	o := ofn{owner: hwnd.Load(), filter: &f[0], file: &buf[0], maxFile: uint32(len(buf)), title: w16(title), flags: 0x80000 | 0x1000 | 0x800 | 0x8}
	o.size = uint32(unsafe.Sizeof(o))
	if r, _, _ := syscall.NewLazyDLL("comdlg32.dll").NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&o))); r == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

// memoryGB is how much memory the biggest graphics card and the whole PC have.
func memoryGB() (gpu, ram float64) {
	var k syscall.Handle
	const class = `SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\`
	for i := 0; i < 20; i++ {
		if syscall.RegOpenKeyEx(syscall.HKEY_LOCAL_MACHINE, w16(class+string([]byte{'0', '0', '0' + byte(i/10), '0' + byte(i%10)})), 0, syscall.KEY_READ, &k) != nil {
			continue
		}
		var b [8]byte
		n, t := uint32(8), uint32(0)
		if syscall.RegQueryValueEx(k, w16("HardwareInformation.qwMemorySize"), nil, &t, &b[0], &n) == nil && n == 8 {
			gpu = max(gpu, float64(binary.LittleEndian.Uint64(b[:]))/1e9)
		}
		syscall.RegCloseKey(k)
	}
	m := struct {
		size, load uint32
		sum        uint64
		rest       [6]uint64
	}{}
	m.size = uint32(unsafe.Sizeof(m))
	if r, _, _ := kern32.NewProc("GlobalMemoryStatusEx").Call(uintptr(unsafe.Pointer(&m))); r != 0 {
		ram = float64(m.sum) / 1e9
	}
	return
}

// signInWindow shows butler's sign-in in a small window of its own, because it may ask something there.
func signInWindow(ctx context.Context, butler string) *exec.Cmd {
	c := exec.CommandContext(ctx, "cmd")
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000, CmdLine: `cmd /s /c "start "Sign in to itch.io" /wait "` + butler + `" login"`}
	return c
}
