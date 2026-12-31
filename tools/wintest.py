# Runs the finished .exe on a real Windows desktop: opens its window, builds and plays games through the chat tools, exports one and runs that too.
import base64, json, os, subprocess, sys, time, threading, queue, urllib.request, glob
os.makedirs('shots', exist_ok=True)
home = os.path.abspath('wt'); env = {**os.environ, 'CRATE_HOME': home, 'CRATE_FEED': 'http://127.0.0.1:9'}
exe = os.path.abspath('CrateEngine.exe')
def shot(n):
    ps = "Add-Type -A System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size);$i.Save('shots\\%s.png');$j=New-Object Drawing.Bitmap $i,960,([int](960*$b.Height/$b.Width));$j.Save('shots\\%s.jpg',[Drawing.Imaging.ImageFormat]::Jpeg)" % (n, n)
    subprocess.run(['powershell', '-NoProfile', '-Command', ps], timeout=60)
    print('SHOT', n, base64.b64encode(open(f'shots/{n}.jpg', 'rb').read()).decode()) # so the picture can be read from the log
app = subprocess.Popen([exe], env=env); live = os.path.join(home, 'data', 'live.json')
for _ in range(60):
    if os.path.exists(live): break
    time.sleep(1)
x = json.load(open(live))
def status(): return json.load(urllib.request.urlopen(urllib.request.Request(f"http://{x['host']}/api/status", headers={'X-Key': x['key']}), timeout=20))
for _ in range(90):
    if status()['windows']: break
    time.sleep(1)
time.sleep(6); shot('1-home'); s = status(); print('windows open:', s['windows']); assert s['windows'] == 1, 'the window never loaded'
procs = subprocess.run(['tasklist'], capture_output=True, text=True).stdout; own = 'msedgewebview2' in procs; print('own window (WebView2):', own)
m = subprocess.Popen([exe, '--mcp'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8'); q = queue.Queue(); threading.Thread(target=lambda: [q.put(l) for l in m.stdout], daemon=True).start(); n = 0
def tool(tool_, **a):
    global n; n += 1; m.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': n, 'method': 'tools/call', 'params': {'name': tool_, 'arguments': a}}) + '\n'); m.stdin.flush(); r = json.loads(q.get(timeout=180))['result']; t = r['content'][0]['text']; print('---', tool_, a.get('name', ''), '\n', t[:900]); return r['isError'], t
bad = []
for k in ['race', 'drag', 'stunt', 'derby', 'getaway', 'coins', 'shootout']:
    e, t = tool('new_game', name='Try ' + k, start_from=k); time.sleep(4)
    if k in ('race', 'getaway'): shot('2-' + k)
    e2, t = tool('test_game', seconds=7, keys=['w'])
    if e or e2 or 'No errors.' not in t: bad.append((k, t[:300]))
e, t = tool('change_game', changes=[{'do': 'add', 'what': 'crate', 'count': 6, 'layout': 'grid', 'x': 0, 'z': 0}]); assert not e, t
time.sleep(3); app.terminate(); time.sleep(3)
r = subprocess.run([exe, '--export', 'Try race'], env=env, capture_output=True, text=True); g = r.stdout.strip(); print('exported', g, r.stderr, os.path.getsize(g)); game = subprocess.Popen([g], env=env); time.sleep(20); shot('3-game-start')
ps = "Add-Type -A System.Windows.Forms;$w=New-Object -ComObject WScript.Shell;$null=$w.AppActivate(%d);Start-Sleep 1;[Windows.Forms.SendKeys]::SendWait('{ENTER}')" % game.pid; subprocess.run(['powershell', '-NoProfile', '-Command', ps], timeout=60); time.sleep(25); shot('4-game-playing'); assert game.poll() is None, 'the finished game closed by itself'; game.terminate()
print('problems:', bad); print('OWN WINDOW' if own else 'FELL BACK TO EDGE'); sys.exit(1 if bad or not own else 0)
