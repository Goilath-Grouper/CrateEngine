# Uses the finished installer on a real Windows desktop, the way a person would: installs, builds and plays games through
# the chat tools, makes a finished game and runs it, updates to a newer version, installs again by hand, and uninstalls.
import psutil, base64, hashlib, http.server, json, os, queue, subprocess, sys, threading, time, traceback, urllib.request, winreg
os.makedirs('shots', exist_ok=True); sys.stdout.reconfigure(line_buffering=True, encoding='utf-8')
home = os.path.abspath('wt'); feed = {}; bad = []; part_ = [a for a in sys.argv[1:] if not a.startswith('-')] # only these parts, if any are named
class Feed(http.server.BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def do_GET(s):
        b = feed.get(s.path); s.send_response(200 if b else 404); s.end_headers(); s.wfile.write(b or b'')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Feed); threading.Thread(target=srv.serve_forever, daemon=True).start()
board = subprocess.run([sys.executable, 'tools/test_pieces.py'], capture_output=True, text=True).stdout.strip().splitlines()[-1]
for d, _, fs in os.walk(board):
    for f_ in fs: feed['/board/' + os.path.relpath(os.path.join(d, f_), board).replace(os.sep, '/')] = open(os.path.join(d, f_), 'rb').read()
env = {**os.environ, 'CRATE_BOARD': f'http://127.0.0.1:{srv.server_port}/board', 'CRATE_HOME': home, 'CRATE_ITCH_CREDS': os.path.join(home, 'fake_creds'), 'CRATE_FEED': f'http://127.0.0.1:{srv.server_port}'}
where = os.path.join(os.environ['LOCALAPPDATA'], 'Programs', 'Crate Engine'); exe = os.path.join(where, 'CrateEngine.exe'); live = os.path.join(home, 'data', 'live.json'); setup = os.path.abspath('Crate-Engine-Setup.exe')
lnk = os.path.join(os.environ['APPDATA'], 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Crate Engine.lnk')
def ps(c): return subprocess.run(['powershell', '-NoProfile', '-Command', c], timeout=180, capture_output=True, text=True).stdout
def shot(n):
    ps("Add-Type -A System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size);$i.Save('shots\\%s.png');$j=New-Object Drawing.Bitmap $i,960,([int](960*$b.Height/$b.Width));$j.Save('shots\\%s.jpg',[Drawing.Imaging.ImageFormat]::Jpeg)" % (n, n))
    print('SHOT', n, base64.b64encode(open(f'shots/{n}.jpg', 'rb').read()).decode()) # so the picture can be read from the log
def keys(pid, k): ps("Add-Type -A System.Windows.Forms;$w=New-Object -ComObject WScript.Shell;$null=$w.AppActivate(%d);Start-Sleep 1;[Windows.Forms.SendKeys]::SendWait('%s')" % (pid, k))
def until(f, sec, what):
    for _ in range(sec * 2):
        try:
            v = f()
            if v: return v
        except Exception: pass
        time.sleep(.5)
    raise Exception('waited too long for ' + what)
def call(path, data=None, wait=30):
    x = json.load(open(live)); r = urllib.request.Request(f"http://{x['host']}/api/{path}", headers={'X-Key': x['key'], 'Content-Type': 'application/json'}, data=None if data is None else json.dumps(data).encode()); return json.load(urllib.request.urlopen(r, timeout=wait))
def ver(): return subprocess.run([exe, '--version'], capture_output=True, text=True, timeout=30).stdout.strip()
def busy(): # what the machine is doing, to tell a slow app from a swamped test machine
    l = []
    for p in psutil.process_iter(['name']):
        try: p.cpu_percent(); l.append(p)
        except Exception: pass
    time.sleep(1); o = []
    for p in l:
        try: o.append((p.cpu_percent(), p.info['name'], p.memory_info().rss >> 20))
        except Exception: pass
    return f"{psutil.virtual_memory().available >> 20} MB free; " + ', '.join(f'{n} {c:.0f}% {m}MB' for c, n, m in sorted(o, reverse=True)[:5])
def part(name, f):
    if part_ and name.split()[0] not in part_: return
    print('  machine:', busy()); t = time.time(); print('=====', name)
    try: f(); print('  ok,', round(time.time() - t), 'seconds')
    except Exception as e: bad.append(f'{name}: {e}'); traceback.print_exc(file=sys.stdout)
def install():
    r = subprocess.run([setup, '/S', '/NOLM'], env=env, timeout=300); assert r.returncode == 0, r.returncode; assert os.path.exists(exe) and os.path.exists(lnk); print('  installed', ver(), sorted(os.listdir(where)))
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Uninstall\CrateEngine') as k: assert winreg.QueryValueEx(k, 'DisplayVersion')[0] == ver()
def png(w, rgb): # a plain square, to see whether a finished game takes it as its icon
    import zlib, struct; k = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d)); return base64.b64encode(b'\x89PNG\r\n\x1a\n' + k(b'IHDR', struct.pack('>IIBBBBB', w, w, 8, 6, 0, 0, 0)) + k(b'IDAT', zlib.compress((b'\0' + bytes([*rgb, 255]) * w) * w)) + k(b'IEND', b'')).decode()
ICON = [png(w, (12, 200, 34)) for w in (16, 32, 48, 256)]
m = None; q = queue.Queue(); n = 0
def tool(tool_, **a):
    global n; n += 1; m.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': n, 'method': 'tools/call', 'params': {'name': tool_, 'arguments': a}}) + '\n'); m.stdin.flush(); r = json.loads(q.get(timeout=170))['result']; t = r['content'][0]['text']; print('  --', tool_, a.get('name', ''), t[:330].replace('\n', ' / ')); return r['isError'], t
def log_(): # the app's own window, and any trouble it had on the way
    p = os.path.join(home, 'data', 'window.log'); print('   window.log:', open(p).read().strip() if os.path.exists(p) else 'nothing went wrong'); return 'msedgewebview2' in subprocess.run(['tasklist'], capture_output=True, text=True).stdout
def window():
    global m; subprocess.Popen([exe], env=env); until(lambda: call('status')['windows'] == 1, 90, 'the window'); time.sleep(6); shot('1-home'); assert log_(), 'it fell back to Edge'
    m = subprocess.Popen([exe, '--mcp'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8'); threading.Thread(target=lambda: [q.put(l) for l in m.stdout], daemon=True).start()
def game(k):
    e, t = tool('new_game', name='Try ' + k, start_from=k); assert not e, t; time.sleep(3)
    if k in ('race', 'derby', 'ladder', 'city', 'yard', 'seasons'): shot('2-' + k)
    e, t = tool('test_game', seconds=6, keys=['w']); assert not e and 'No errors.' in t, t[:300]
def finished(): # with the editor still open, as when someone presses Make the .exe
    if not os.path.exists(os.path.join(home, 'home', 'Projects', 'Try race')): tool('new_game', name='Try race', start_from='race'); time.sleep(4)
    call('project/save', {'id': 'Try race', 'project': call('project?id=Try%20race')}); t = time.time(); r = call('export', {'id': 'Try race', 'icon': ICON}, 200); g = r['path']; print('  made', g, r['size'], 'bytes in', round(time.time() - t, 1), 'seconds'); t = time.time(); v = subprocess.run([g, '--version'], capture_output=True, text=True, timeout=200).stdout.strip(); print('  first start took', round(time.time() - t, 1), v); c = ps("Add-Type -A System.Drawing;$i=[Drawing.Icon]::ExtractAssociatedIcon('%s').ToBitmap();$i.GetPixel(16,16).ToString()" % g); print('  the middle of its icon is', c.strip()); assert 'R=12, G=200, B=34' in c, 'the icon did not change'
    d = os.path.join(home, 'Crate Engine games', 'Try race'); os.makedirs(d, exist_ok=True); open(os.path.join(d, 'save.json'), 'w').write('{"pref":{"quality":"low","prefs":{"mode":"full"}}}') # there's no graphics card here, and the game asks for full screen
    p = subprocess.Popen([g], env=env); time.sleep(20); shot('3-game-start'); keys(p.pid, '{ENTER}'); time.sleep(25); shot('4-game-playing'); assert p.poll() is None, 'it closed by itself'; import ctypes; from ctypes import wintypes; u = ctypes.windll.user32; w = u.FindWindowW(None, 'Try race'); r = wintypes.RECT(); u.GetWindowRect(w, ctypes.byref(r)); sw, sh = u.GetSystemMetrics(0), u.GetSystemMetrics(1); print('  window', w, r.left, r.top, r.right, r.bottom, 'screen', sw, sh); assert w and r.right - r.left == sw and r.bottom - r.top == sh, 'the game did not go full screen'; p.kill()
def newer(): # the parts that came with 1.1, through the same door Claude uses
    e, t = tool('new_game', name='Big one', start_from='blank'); assert not e, t
    e, t = tool('change_game', changes=[{'do': 'add', 'what': 'player', 'x': 0}, {'do': 'add', 'what': 'mechanic', 'name': 'Walt', 'x': 3, 'set': {'skin': 'brown', 'hair': 'ginger', 'freckles': .6}}, {'do': 'game', 'set': {'vignette': .5, 'dof': .5, 'blur': .4}}, {'do': 'rule', 'name': 'Walt', 'when': {'type': 'use', 'text': 'Talk'}, 'actions': [{'type': 'story', 'name': 'Hello'}]},
        {'do': 'story', 'name': 'Hello', 'steps': [{'type': 'talk', 'who': 'Walt', 'text': 'You again'}, {'type': 'ask', 'text': 'Well?', 'options': ['Race me', 'Bye']}]}, {'do': 'screen', 'name': 'Shop', 'when': 'none', 'items': [{'type': 'button', 'x': 100, 'y': 100, 'w': 300, 'h': 90, 'text': 'Close', 'actions': ['play']}]},
        {'do': 'scene', 'name': 'Downtown', 'start_from': 'city'}, {'do': 'world', 'in': 'Downtown', 'set': {'weather': 'storm', 'police': True}}, {'do': 'career', 'set': {'cash': 900}}]); assert not e and 'career' in t, t
    e, t = tool('look'); assert 'Downtown' in t and 'Hello (2 steps)' in t and 'Career on' in t, t[:600]; time.sleep(4); shot('8-new'); e, t = tool('test_game', seconds=4, keys=['w']); assert not e and 'No errors.' in t, t[:300]
def latest(): # 1.7: versions, sounds, the computer player, and pieces online
    e, t = tool('new_game', name='Small one', start_from='blank'); assert not e, t; e, t = tool('change_game', changes=[{'do': 'add', 'what': 'player'}, {'do': 'add', 'what': 'hatch', 'name': 'Red car', 'x': 6, 'z': 6}, {'do': 'add', 'what': 'coin', 'x': 5, 'z': 0, 'count': 3, 'spacing': 3}, {'do': 'add', 'what': 'coin', 'name': 'High coin', 'x': 0, 'z': 9, 'y': 12}, {'do': 'add', 'what': 'finish', 'x': 18, 'z': 0}, {'do': 'sound', 'kind': 'engine', 'name': 'Screamer', 'from': 'v10', 'use': 'Red car'}, {'do': 'sound', 'kind': 'music', 'from': 'race'}]); assert not e and 'Problems' not in t and 'for 1 car' in t, t; time.sleep(2)
    p = call('project?id=Small%20one'); assert len(p['sounds']) == 2 and p['scenes'][0]['world']['music'].startswith('made/'), p['sounds']
    e, t = tool('play_test'); assert not e and 'Won in' in t and 'High coin looks out of reach' in t, t; e, t = tool('test_game', seconds=3, keys=['w']); assert not e and 'No errors.' in t, t
    call('version/keep', {'id': 'Small one', 'what': 'named', 'name': 'Works'}); e, t = tool('change_game', changes=[{'do': 'clear'}]); assert not e, t; time.sleep(2); l = call('versions?id=Small%20one'); print('  ', [(v['why'], v['name'], v['things']) for v in l]); k = next(v for v in l if v['name'] == 'Works'); assert k['things'] == 7, k; import urllib.parse; g = call('version?id=Small%20one&v=' + urllib.parse.quote(k['v'])); assert len(g['scenes'][0]['objects']) == 7
    l = call('board'); print('  ', len(l), 'pieces online'); assert len(l) >= 10; n = call('board/take', {'id': l[0]['id']})['name']; r = call('piece/take', {'id': 'Small one', 'name': n}); assert r['objects']; shot('9-latest')
def models(): # the list of models, this PC's memory, and the check when LM Studio isn't there
    r = call('lm/models'); print('  graphics memory', r['gpu'], 'GB, memory', r['ram'], 'GB, best', [o['name'] for o in r['list'] if o['best']]); assert len(r['list']) == 8 and r['ram'] > 3 and any('abliterated' in o['name'] for o in r['list']); c = call('lm/check', {}, 60); print(' ', c); assert not c['ok'] and 'listening' in c['steps'][0]['text']
def web(): # the web version, in a real Firefox and a real Edge, inside a page of another site, the way itch.io shows it
    if not os.path.exists(os.path.join(home, 'home', 'Projects', 'Try race')): tool('new_game', name='Try race', start_from='race'); time.sleep(4)
    p = call('project?id=Try%20race'); p['uid'] = 'wt'; call('project/save', {'id': 'Try race', 'project': p}); import re, zipfile; r = call('export/web', {'id': 'Try race', 'models': sorted(set(re.findall(r'lib/[\w-]+\.glb', json.dumps(p))))}, 60); z = zipfile.ZipFile(r['path']); assert r['path'].endswith(os.path.join('Finished games', 'Try race', 'Web', 'Try race web.zip')), r['path']; print('  ', r['size'], 'bytes,', len(z.namelist()), 'files'); z.extractall('webgame')
    class Site(http.server.SimpleHTTPRequestHandler):
        def __init__(s, *a, **k): super().__init__(*a, directory='webgame', **k)
        def log_message(s, *a): pass
        def do_GET(s):
            if s.path != '/page': return super().do_GET()
            b = f'<body style="margin:0"><iframe width=1000 height=600 allow="autoplay; fullscreen *; gamepad" src="http://127.0.0.1:{site.server_port}/index.html"></iframe>'.encode(); s.send_response(200); s.send_header('Content-Type', 'text/html'); s.end_headers(); s.wfile.write(b)
    site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start(); from selenium import webdriver; from selenium.webdriver.common.by import By
    for n in ('firefox', 'edge'):
        o = getattr(webdriver, n.capitalize() + 'Options')(); o.add_argument('--headless')
        if n == 'firefox': [o.set_preference(k, True) for k in ('webgl.force-enabled', 'webgl.angle.force-warp')] # this machine has no graphics card
        d = getattr(webdriver, n.capitalize())(options=o)
        try:
            d.set_window_size(1040, 760); d.get(f'http://localhost:{site.server_port}/page'); d.switch_to.frame(0); until(lambda: d.find_elements(By.CSS_SELECTOR, '#title.on button') or d.execute_script("return document.querySelector('#load.bad')?.textContent"), 60, n); bad_ = d.execute_script("return document.querySelector('#load.bad')?.textContent")
            if bad_: print('  ', n, 'says', bad_); assert n == 'edge' or '3D' in bad_, bad_; continue # no 3D without a graphics card in some browsers, and then the game has to say so
            d.find_element(By.CSS_SELECTOR, '#title button').click(); until(lambda: d.execute_script('return !!window.__game && __game.running && __game.time > 4.5'), 150, n + ' to play'); print('  ', n, d.capabilities.get('browserVersion'), 'plays:', d.execute_script("const g=__game;g.setPref('vignette','high');g.prefGo&&g.prefGo();return [g.quality,Math.round(g.fps),g.cars.length,g.gl.getContext().getError()].join()")); d.switch_to.default_content(); d.save_screenshot('shots/web.png'); d.switch_to.frame(0); from PIL import Image; Image.open('shots/web.png').convert('RGB').save('shots/web-' + n + '.jpg', quality=70); print('SHOT', 'web-' + n, base64.b64encode(open('shots/web-' + n + '.jpg', 'rb').read()).decode())
            d.refresh(); d.switch_to.frame(0); until(lambda: d.execute_script("return localStorage.getItem('crate game wt')"), 30, 'the save'); assert '"vignette":"high"' in d.execute_script("return localStorage.getItem('crate game wt')")
        finally: d.quit()
def mud(): # the soft ground and FSR in a real Edge, where Windows compiles the graphics code its own way
    if not os.path.exists(os.path.join(home, 'home', 'Projects', 'Try mud')): tool('new_game', name='Try mud', start_from='mud'); time.sleep(4)
    import re, zipfile; p = call('project?id=Try%20mud'); p['uid'] = 'wm'; call('project/save', {'id': 'Try mud', 'project': p}); r = call('export/web', {'id': 'Try mud', 'models': sorted(set(re.findall(r'lib/[\w-]+\.glb', json.dumps(p))))}, 60); zipfile.ZipFile(r['path']).extractall('mudgame')
    class Site(http.server.SimpleHTTPRequestHandler):
        def __init__(s, *a, **k): super().__init__(*a, directory='mudgame', **k)
        def log_message(s, *a): pass
    site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start(); from selenium import webdriver; from selenium.webdriver.common.by import By
    for n in ('firefox', 'edge'):
        o = getattr(webdriver, n.capitalize() + 'Options')(); o.add_argument('--headless')
        if n == 'firefox': [o.set_preference(k, True) for k in ('webgl.force-enabled', 'webgl.angle.force-warp')]
        d = getattr(webdriver, n.capitalize())(options=o)
        try:
            d.set_window_size(1000, 640); d.get(f'http://localhost:{site.server_port}/index.html'); until(lambda: d.find_elements(By.CSS_SELECTOR, '#title.on button') or d.execute_script("return document.querySelector('#load.bad')?.textContent"), 60, n); bad_ = d.execute_script("return document.querySelector('#load.bad')?.textContent")
            if bad_: print('  ', n, 'says', bad_); continue
            d.find_element(By.CSS_SELECTOR, '#title button').click(); until(lambda: d.execute_script('return !!window.__game && __game.running && __game.time > 1'), 240, n + ' to play')
            r = d.execute_script("""const g=__game,c=g.me.car,out=[];g.loop=()=>{};g.running=false;g.control=()=>{};for(let i=0;i<600;i++){Object.assign(c.in,{gas:1,brake:0,steer:0,hand:0,nitro:0});g.step();g.step();g.update(1/60);if(i%4===0)g.draw(1/15,1);}for(const [q,u,w] of [['low','off','fsr'],['medium','off','fsr'],['medium','speed','crate'],['medium','speed','fsr']]){g.setQuality(q);g.setPref('upWith',w);g.setPref('upscale',u);for(let i=0;i<3;i++)g.render();out.push(q+u+' '+g.gl.getContext().getError());}const bad=g.gl.info.programs.filter(p=>p.diagnostics&&!p.diagnostics.runnable).map(p=>p.name+': '+p.diagnostics.fragmentShader.log.slice(0,400)+p.diagnostics.vertexShader.log.slice(0,200)+p.diagnostics.programLog.slice(0,200));return {out,bad,sunk:Math.max(...c.wheels.map(w=>w.sunk||0)),moved:c.p.distanceTo(g.spawnAt.pos),tiles:g.mud.count,programs:g.gl.info.programs.length,fsr:g.optic.k.fsr}"""); print('  ', n, r)
            d.save_screenshot('shots/mud.png'); from PIL import Image; Image.open('shots/mud.png').convert('RGB').save('shots/mud-' + n + '.jpg', quality=70); print('SHOT', 'mud-' + n, base64.b64encode(open('shots/mud-' + n + '.jpg', 'rb').read()).decode()); assert not r['bad'] and r['sunk'] > .1 and r['moved'] > 5 and r['fsr'] and all(x.endswith(' 0') for x in r['out']), r
        finally: d.quit()
def itch(): # itch.io's real upload tool, with a sign-in that can't be right: nothing may be sent, and the reason has to be clear
    c = os.path.join(home, 'fake_creds'); e = call('itch'); print('  ', e); assert not e['signed']; os.makedirs(os.path.dirname(c), exist_ok=True); open(c, 'w').write('not-a-real-key'); assert call('itch')['signed']
    call('itch/send', {'id': 'Try race', 'data': 'https://crate-engine-test.itch.io/nothing', 'what': '1.0', 'web': True, 'models': []}); until(lambda: not call('itch')['busy'], 180, 'itch.io'); e = call('itch'); print('  ', e); assert e['tool'] and not e['done'] and e['err'], e; assert "didn't accept the sign-in" in e['err'] or 'no game at' in e['err'], e; os.remove(c)
    print('  ', subprocess.run([os.path.join(home, 'data', 'butler', 'butler.exe'), 'version'], capture_output=True, text=True).stderr.strip()[:120])
def script(): # the same from a command line
    t = time.time(); f = open('export.txt', 'w'); p = subprocess.Popen([exe, '--export', 'Try race'], env={**env, 'CRATE_TRACE': '1'}, stdout=f, stderr=f); 
    try: p.wait(150)
    finally: print('  after', round(time.time() - t, 1), 'seconds:', open('export.txt').read())
def update(): # the chat tool is still running the old file, and the window is open: the hardest case
    b = open('Next-Setup.exe', 'rb').read(); feed['/download/v9.9.9/Crate-Engine-Setup.exe'] = b; feed['/latest/download/latest.json'] = json.dumps({'version': '9.9.9', 'sha256': hashlib.sha256(b).hexdigest(), 'size': len(b), 'notes': 'Test'}).encode()
    old = json.load(open(live))['key']; call('update/check', {}); until(lambda: call('status')['update']['phase'] == 'ready', 60, 'the download'); call('update/restart', {}); until(lambda: json.load(open(live))['key'] != old and call('start')['version'] == '9.9.9', 120, 'the new version to open by itself'); until(lambda: call('status')['windows'] == 1, 90, 'its window'); assert ver() == '9.9.9'; assert any(p['name'] == 'Try race' for p in call('projects')), 'the games are gone'; print('  now', ver(), sorted(os.listdir(where)))
def close(): # like pressing the X
    m.kill(); subprocess.run(['taskkill', '/IM', 'CrateEngine.exe'], capture_output=True); until(lambda: 'CrateEngine.exe' not in subprocess.run(['tasklist'], capture_output=True, text=True).stdout, 40, 'the window to close')
def byhand():
    p = subprocess.Popen([setup, '/NOLM'], env=env); time.sleep(5); shot('5-setup'); keys(p.pid, '{ENTER}'); time.sleep(2); shot('6-setup-tools'); keys(p.pid, '{ENTER}'); until(lambda: ver() == open('version.go').read().split('"')[1], 90, 'the files'); time.sleep(4); shot('7-setup-done'); p.kill()
def lmstudio(): r = subprocess.run([setup, '/S'], env=env, timeout=900); f = [os.path.expandvars(x) for x in (r'%LOCALAPPDATA%\Programs\LM Studio\LM Studio.exe', r'%PROGRAMFILES%\LM Studio\LM Studio.exe')]; print('  installer said', r.returncode, 'and LM Studio is', [x for x in f if os.path.exists(x)] or 'NOT THERE'); assert any(map(os.path.exists, f)), 'LM Studio did not install'
def uninstall():
    d = os.path.join(home, 'home', 'Projects', 'Try race'); os.makedirs(d, exist_ok=True); open(os.path.join(d, 'project.json'), 'a').close()
    subprocess.run([os.path.join(where, 'Uninstall.exe'), '/S'], env=env); until(lambda: not os.path.exists(exe) and not os.path.exists(lnk), 60, 'it to go away'); assert os.path.exists(os.path.join(home, 'home', 'Projects', 'Try race', 'project.json')), 'it deleted a game'
part('install', install); part('window', window)
for k in ['race', 'drag', 'stunt', 'derby', 'getaway', 'coins', 'shootout']: part('game ' + k, lambda: game(k))
for k in ['ladder', 'city', 'rally', 'grudge', 'duel', 'yard', 'seasons']: part('bigger ' + k, lambda: game(k))
part('newer things', newer); part('latest things', latest); part('models', models); part('web', web); part('mud', mud); part('itch', itch)
part('finished game', finished); part('export from a script', script); part('update by itself', update); part('close', close); part('byhand, the installer', byhand)
part('LM Studio', lmstudio)
part('uninstall', uninstall); subprocess.run(['taskkill', '/F', '/IM', 'CrateEngine.exe'], capture_output=True); subprocess.run(['taskkill', '/F', '/IM', 'msedgewebview2.exe'], capture_output=True)
print('RESULT', 'all good' if not bad else '\n  '.join(['problems:'] + bad)); sys.stdout.flush(); os._exit(1 if bad else 0)
