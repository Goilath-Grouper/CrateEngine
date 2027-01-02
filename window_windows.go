package main

// A plain Windows window with the browser view that comes with Windows (WebView2) filling it.
// It talks to WebView2 directly, so the app needs no extra files beside it.

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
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
	onAgain    func()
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
	wmAgain = 0x8004
	wmShow  = 0x8005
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

type monitor struct {
	Size       uint32
	Full, Work rect
	Flags      uint32
	Name       [32]uint16
}

var wantShow atomic.Pointer[Show]

// monitors lists the screens, the main one first, then left to right.
func monitors() []monitor {
	var l []monitor
	cb := syscall.NewCallback(func(o, dc, rc, data uintptr) uintptr {
		m := monitor{Size: uint32(unsafe.Sizeof(monitor{}))}
		if r, _, _ := pUser("GetMonitorInfoW").Call(o, uintptr(unsafe.Pointer(&m))); r != 0 {
			l = append(l, m)
		}
		return 1
	})
	pUser("EnumDisplayMonitors").Call(0, 0, cb, 0)
	sort.SliceStable(l, func(a, b int) bool {
		if l[a].Flags&1 != l[b].Flags&1 {
			return l[a].Flags&1 == 1
		}
		return l[a].Full.L < l[b].Full.L
	})
	return l
}
func windowScreens() Screens {
	s := Screens{Can: hwnd.Load() != 0, Full: isFull}
	for _, m := range monitors() {
		s.List = append(s.List, Screen{W: int(m.Full.R - m.Full.L), H: int(m.Full.B - m.Full.T), Main: m.Flags&1 == 1})
	}
	return s
}
func windowShow(d Show) {
	wantShow.Store(&d)
	if h := hwnd.Load(); h != 0 {
		postMsg.Call(h, wmShow, 0, 0)
	}
}

// setShow puts the window on a monitor, full screen or at a size.
func setShow(h uintptr, d Show) {
	style := ^uintptr(15) // GWL_STYLE
	m := monitor{Size: uint32(unsafe.Sizeof(monitor{}))}
	if l := monitors(); d.Monitor >= 1 && d.Monitor <= len(l) {
		m = l[d.Monitor-1]
	} else {
		o, _, _ := pUser("MonitorFromWindow").Call(h, 2)
		pUser("GetMonitorInfoW").Call(o, uintptr(unsafe.Pointer(&m)))
	}
	if d.Full {
		if !isFull {
			savedStyle, _, _ = getLong.Call(h, style)
			pUser("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&savedRect)))
			setLong.Call(h, style, savedStyle&^0x00CF0000)
		}
		isFull = true
		setPos.Call(h, 0, uintptr(m.Full.L), uintptr(m.Full.T), uintptr(m.Full.R-m.Full.L), uintptr(m.Full.B-m.Full.T), 0x0024)
		fit(h)
		return
	}
	if isFull {
		setLong.Call(h, style, savedStyle)
		isFull = false
	}
	pUser("ShowWindow").Call(h, 9) // out of maximized, so the size holds
	var now rect
	pUser("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&now)))
	if savedRect.R > savedRect.L && now.R-now.L >= m.Full.R-m.Full.L {
		now = savedRect
	}
	w, t := now.R-now.L, now.B-now.T
	if d.W > 0 && d.H > 0 { // the picture itself gets this size, the frame goes around it
		st, _, _ := getLong.Call(h, style)
		r := rect{0, 0, int32(d.W), int32(d.H)}
		pUser("AdjustWindowRectEx").Call(uintptr(unsafe.Pointer(&r)), st, 0, 0)
		w, t = r.R-r.L, r.B-r.T
	}
	w, t = min(w, m.Work.R-m.Work.L), min(t, m.Work.B-m.Work.T)
	setPos.Call(h, 0, uintptr(m.Work.L+(m.Work.R-m.Work.L-w)/2), uintptr(m.Work.T+(m.Work.B-m.Work.T-t)/2), uintptr(w), uintptr(t), 0x0024)
	fit(h)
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
	case wmShow:
		if d := wantShow.Load(); d != nil {
			setShow(h, *d)
		}
		return 0
	case wmAgain:
		if onAgain != nil && view == nil {
			onAgain()
		}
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

// viewLog notes why the view didn't start, so a problem can be found later.
func viewLog(data, step string, hr uintptr) {
	p := filepath.Join(data, "window.log")
	if s, err := os.Stat(p); err == nil && s.Size() > 20<<10 {
		os.Remove(p)
	}
	if f, err := os.OpenFile(p, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600); err == nil {
		fmt.Fprintf(f, "%s %s: %s, %08X\r\n", time.Now().Format("2006-01-02 15:04:05"), version, step, uint32(hr))
		f.Close()
	}
}

// runWindow shows the app until its window closes. It answers false if the
// view couldn't start, and the app then opens in Edge instead.
func runWindow(title, url, data string, big bool, closing func()) bool {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if os.Getenv("CRATE_NOVIEW") != "" {
		return false
	}
	var create *syscall.Proc
	for try := 0; create == nil; try++ { // Windows may be putting a newer WebView2 in place this very moment
		step := "no WebView2 found"
		if f := viewDLL(); f != "" {
			step = "couldn't load " + f
			if dll, err := syscall.LoadDLL(f); err == nil {
				if create, _ = dll.FindProc("CreateWebViewEnvironmentWithOptionsInternal"); create != nil {
					break
				}
			}
		}
		viewLog(data, step, 0)
		if try == 4 {
			return false
		}
		time.Sleep(time.Second)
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
	giveUp := func() { viewFailed.Store(true); postMsg.Call(h, wmGiveU, 0, 0) }
	tries := 0
	fail := func(step string, hr uintptr) { // starting it can go wrong once and work right after, so try a few times
		viewLog(data, step, hr)
		if tries++; tries > 4 {
			giveUp()
			return
		}
		wait := time.Duration(tries) * 700 * time.Millisecond
		go func() { time.Sleep(wait); postMsg.Call(h, wmAgain, 0, 0) }()
	}
	made := newHandler(func(hr uintptr, env *com) {
		if int32(hr) < 0 || env == nil {
			fail("no environment", hr)
			return
		}
		env.call(1)
		env.call(3, h, uintptr(unsafe.Pointer(newHandler(func(hr uintptr, c *com) {
			if int32(hr) < 0 || c == nil {
				fail("no view", hr)
				return
			}
			c.call(1)
			var p, st *com
			c.call(25, uintptr(unsafe.Pointer(&p)))
			if p == nil {
				fail("no page", 0)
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
	onAgain = func() {
		dir := "View"
		if tries > 2 { // its folder may be what's wrong
			dir = "View 2"
		}
		if r, _, _ := create.Call(1, 0, uintptr(unsafe.Pointer(w16(filepath.Join(data, dir)))), 0, uintptr(unsafe.Pointer(made))); int32(r) < 0 {
			fail("couldn't start", r)
		}
	}
	onAgain()
	go func() {
		time.Sleep(40 * time.Second)
		if !viewReady.Load() {
			viewLog(data, "took too long", 0)
			giveUp()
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
