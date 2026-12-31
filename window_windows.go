package main

// A plain Windows window with the browser view that comes with Windows (WebView2) filling it.
// It talks to WebView2 directly, so the app needs no extra files beside it.

import (
	"os"
	"path/filepath"
	"runtime"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

type rect struct{ L, T, R, B int32 }
type wndClass struct {
	Size, Style               uint32
	Proc                      uintptr
	ClsExtra, WndExtra        int32
	Inst, Icon, Cursor, Brush uintptr
	Menu, Name                *uint16
	IconSm                    uintptr
}
type winMsg struct {
	Hwnd    uintptr
	Msg     uint32
	W, L    uintptr
	Time    uint32
	X, Y    int32
	Private uint32
}
type com struct{ vt *[128]uintptr }

func (c *com) call(i int, a ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(c.vt[i], append([]uintptr{uintptr(unsafe.Pointer(c))}, a...)...)
	return r
}

type handler struct { // what WebView2 calls back when something is ready
	vt *[4]uintptr
	f  func(hr uintptr, p *com)
}

var (
	hwnd       atomic.Uintptr
	view       *com // the view's controller
	page       *com
	keep       []any // so Go doesn't tidy these away while Windows still uses them
	onClose    func()
	isFull     bool
	savedStyle uintptr
	savedRect  rect
	pUser      = func(n string) *syscall.LazyProc { return user32.NewProc(n) }
	defProc    = pUser("DefWindowProcW")
	getClient  = pUser("GetClientRect")
	setPos     = pUser("SetWindowPos")
	getLong    = pUser("GetWindowLongPtrW")
	setLong    = pUser("SetWindowLongPtrW")
	postMsg    = pUser("PostMessageW")
	handlerVT  *[4]uintptr
	viewReady  atomic.Bool
	viewFailed atomic.Bool
)

const (
	wmFull  = 0x8001
	wmQuit  = 0x8002
	wmGiveU = 0x8003
)

func newHandler(f func(uintptr, *com)) *handler {
	if handlerVT == nil {
		handlerVT = &[4]uintptr{
			syscall.NewCallback(func(this, iid, out uintptr) uintptr { *(*uintptr)(unsafe.Pointer(out)) = this; return 0 }),
			syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
			syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
			syscall.NewCallback(func(this *handler, hr uintptr, p *com) uintptr { this.f(hr, p); return 0 }),
		}
	}
	h := &handler{handlerVT, f}
	keep = append(keep, h)
	return h
}
func regString(root uintptr, path, name string) string {
	var k uintptr
	if r, _, _ := advapi.NewProc("RegOpenKeyExW").Call(root, uintptr(unsafe.Pointer(w16(path))), 0, 0x20019, uintptr(unsafe.Pointer(&k))); r != 0 {
		return ""
	}
	defer advapi.NewProc("RegCloseKey").Call(k)
	b := make([]uint16, 1024)
	n := uint32(len(b) * 2)
	if r, _, _ := advapi.NewProc("RegQueryValueExW").Call(k, uintptr(unsafe.Pointer(w16(name))), 0, 0, uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&n))); r != 0 {
		return ""
	}
	return syscall.UTF16ToString(b)
}

// viewDLL finds the WebView2 that Windows keeps up to date.
func viewDLL() string {
	const id = `{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
	for _, q := range []struct {
		root uintptr
		path string
	}{{0x80000002, `SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\ClientState\` + id}, {0x80000002, `SOFTWARE\Microsoft\EdgeUpdate\ClientState\` + id}, {0x80000001, `SOFTWARE\Microsoft\EdgeUpdate\ClientState\` + id}} {
		if d := regString(q.root, q.path, "EBWebView"); d != "" {
			f := filepath.Join(d, `EBWebView\x64\EmbeddedBrowserWebView.dll`)
			if _, err := os.Stat(f); err == nil {
				return f
			}
		}
	}
	for _, e := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		m, _ := filepath.Glob(filepath.Join(os.Getenv(e), `Microsoft\EdgeWebView\Application\*\EBWebView\x64\EmbeddedBrowserWebView.dll`))
		if len(m) > 0 {
			return m[len(m)-1]
		}
	}
	return ""
}
func fit(h uintptr) {
	if view == nil {
		return
	}
	var r rect
	getClient.Call(h, uintptr(unsafe.Pointer(&r)))
	view.call(6, uintptr(unsafe.Pointer(&r)))
}
func toggleFull(h uintptr) {
	style := ^uintptr(15) // GWL_STYLE
	if !isFull {
		savedStyle, _, _ = getLong.Call(h, style)
		pUser("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&savedRect)))
		type mon struct {
			Size       uint32
			Full, Work rect
			Flags      uint32
		}
		m := mon{Size: uint32(unsafe.Sizeof(mon{}))}
		o, _, _ := pUser("MonitorFromWindow").Call(h, 2)
		pUser("GetMonitorInfoW").Call(o, uintptr(unsafe.Pointer(&m)))
		setLong.Call(h, style, savedStyle&^0x00CF0000)
		setPos.Call(h, 0, uintptr(m.Full.L), uintptr(m.Full.T), uintptr(m.Full.R-m.Full.L), uintptr(m.Full.B-m.Full.T), 0x0024)
	} else {
		setLong.Call(h, style, savedStyle)
		setPos.Call(h, 0, uintptr(savedRect.L), uintptr(savedRect.T), uintptr(savedRect.R-savedRect.L), uintptr(savedRect.B-savedRect.T), 0x0024)
	}
	isFull = !isFull
	fit(h)
}
func wndProc(h, m, w, l uintptr) uintptr {
	switch m {
	case 0x0005: // sized
		if view != nil {
			fit(h)
		}
		return 0
	case 0x0003: // moved
		if view != nil {
			view.call(23)
		}
	case 0x0007: // got the keyboard
		if view != nil {
			view.call(12, 0)
		}
		return 0
	case 0x0014: // background: leave it, so nothing flashes white
		return 1
	case 0x02E0: // moved to a screen with another scale
		r := (*rect)(unsafe.Pointer(l))
		setPos.Call(h, 0, uintptr(r.L), uintptr(r.T), uintptr(r.R-r.L), uintptr(r.B-r.T), 0x0014)
		return 0
	case wmFull:
		toggleFull(h)
		return 0
	case 0x0010: // the person pressed close: let the page finish saving first
		pUser("ShowWindow").Call(h, 0)
		f := onClose
		go func() {
			if f != nil {
				f()
			}
			postMsg.Call(h, wmQuit, 0, 0)
		}()
		return 0
	case wmQuit, wmGiveU:
		if view != nil {
			view.call(24)
			view = nil
		}
		pUser("DestroyWindow").Call(h)
		return 0
	case 0x0002:
		pUser("PostQuitMessage").Call(0)
		return 0
	}
	r, _, _ := defProc.Call(h, m, w, l)
	return r
}

// runWindow shows the app until its window closes. It answers false if the
// view couldn't start, and the app then opens in Edge instead.
func runWindow(title, url, data string, big bool, closing func()) bool {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	f := viewDLL()
	if f == "" || os.Getenv("CRATE_NOVIEW") != "" {
		return false
	}
	dll, err := syscall.LoadDLL(f)
	if err != nil {
		return false
	}
	create, err := dll.FindProc("CreateWebViewEnvironmentWithOptionsInternal")
	if err != nil {
		return false
	}
	user32.NewProc("SetProcessDpiAwarenessContext").Call(^uintptr(3)) // sharp on every screen
	ole32.NewProc("CoInitializeEx").Call(0, 2)
	onClose = closing
	inst, _, _ := kern32.NewProc("GetModuleHandleW").Call(0)
	icon, _, _ := pUser("LoadImageW").Call(inst, 1, 1, 0, 0, 0x40)
	cur, _, _ := pUser("LoadCursorW").Call(0, 32512)
	cls := wndClass{Proc: syscall.NewCallback(wndProc), Inst: inst, Icon: icon, IconSm: icon, Cursor: cur, Name: w16("CrateEngineWindow")}
	cls.Size = uint32(unsafe.Sizeof(cls))
	keep = append(keep, &cls)
	pUser("RegisterClassExW").Call(uintptr(unsafe.Pointer(&cls)))
	sw, _, _ := pUser("GetSystemMetrics").Call(0)
	sh, _, _ := pUser("GetSystemMetrics").Call(1)
	W, H := min(int(sw)*88/100, 2200), min(int(sh)*86/100, 1300)
	h, _, _ := pUser("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(cls.Name)), uintptr(unsafe.Pointer(w16(title))), 0x00CF0000|0x02000000, uintptr((int(sw)-W)/2), uintptr((int(sh)-H)/2), uintptr(W), uintptr(H), 0, 0, inst, 0)
	if h == 0 {
		return false
	}
	hwnd.Store(h)
	dark := uint32(1)
	dwm.NewProc("DwmSetWindowAttribute").Call(h, 20, uintptr(unsafe.Pointer(&dark)), 4)
	fail := func() { viewFailed.Store(true); postMsg.Call(h, wmGiveU, 0, 0) }
	made := newHandler(func(hr uintptr, env *com) {
		if int32(hr) < 0 || env == nil {
			fail()
			return
		}
		env.call(1)
		env.call(3, h, uintptr(unsafe.Pointer(newHandler(func(hr uintptr, c *com) {
			if int32(hr) < 0 || c == nil {
				fail()
				return
			}
			c.call(1)
			var p, st *com
			c.call(25, uintptr(unsafe.Pointer(&p)))
			if p == nil {
				fail()
				return
			}
			view, page = c, p
			if p.call(3, uintptr(unsafe.Pointer(&st))); st != nil {
				st.call(10, 0) // no status bar
				st.call(14, 0) // no right-click browser menu
				st.call(18, 0) // no page zoom
			}
			fit(h)
			c.call(4, 1)
			p.call(5, uintptr(unsafe.Pointer(w16(url))))
			viewReady.Store(true)
			how := uintptr(5)
			if big {
				how = 3
			}
			pUser("ShowWindow").Call(h, how)
			c.call(12, 0)
		}))))
	})
	r, _, _ := create.Call(1, 0, uintptr(unsafe.Pointer(w16(filepath.Join(data, "View")))), 0, uintptr(unsafe.Pointer(made)))
	if int32(r) < 0 {
		pUser("DestroyWindow").Call(h)
		return false
	}
	go func() {
		time.Sleep(25 * time.Second)
		if !viewReady.Load() {
			fail()
		}
	}()
	var m winMsg
	get, tr, dis := pUser("GetMessageW"), pUser("TranslateMessage"), pUser("DispatchMessageW")
	for {
		r, _, _ := get.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		tr.Call(uintptr(unsafe.Pointer(&m)))
		dis.Call(uintptr(unsafe.Pointer(&m)))
	}
	hwnd.Store(0)
	return !viewFailed.Load()
}
func windowFull() {
	if h := hwnd.Load(); h != 0 {
		postMsg.Call(h, wmFull, 0, 0)
	}
}
func windowClose() {
	if h := hwnd.Load(); h != 0 {
		postMsg.Call(h, wmQuit, 0, 0)
	}
}
func windowTitle(s string) {
	if h := hwnd.Load(); h != 0 {
		pUser("SetWindowTextW").Call(h, uintptr(unsafe.Pointer(w16(s))))
	}
}
