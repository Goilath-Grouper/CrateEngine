"""Tries to get bad things past tools/pieces.py, and walks a post from start to end with a pretend GitHub."""
import glob, io, json, os, sys, tempfile, urllib.error, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ['BOARD'] = tempfile.mkdtemp()
import pieces as P
from PIL import Image

pic = io.BytesIO(); Image.new('RGB', (64, 40), 'red').save(pic, 'JPEG'); pic = pic.getvalue()
glb = lambda j: (lambda b: b'glTF' + (2).to_bytes(4, 'little') + (20 + len(b)).to_bytes(4, 'little') + len(b).to_bytes(4, 'little') + b'JSON' + b)(json.dumps(j).encode())


def make(objs=None, files=None, pic=pic, **m):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        z.writestr('piece.json', json.dumps({'name': 'Shed', 'by': 'Dan', 'kind': 'buildings', 'about': 'A shed', 'objects': objs or [{'kind': 'box', 'name': 'Wall', 'texture': 'brick'}], **m}))
        z.writestr('picture.jpg', pic)
        for n, x in (files or {}).items(): z.writestr(n, x)
    return b.getvalue()


def no(why, b):
    try: P.check(b)
    except P.Problem as e: assert why in str(e), (why, str(e)); return
    raise AssertionError('let through: ' + why)


ok = P.check(make()); assert ok['name'] == 'Shed' and ok['things'] == 1 and ok['kind'] == 'buildings'
P.check(make([{'kind': 'model', 'model': 'assets/a b.glb'}], {'files/a b.glb': glb({'images': [{'uri': 'data:image/png;base64,AA'}]})}))
no('not a .zip', b'hello'); no('script', make([{'kind': 'box', 'script': 'game.win()'}])); no('web address', make([{'kind': 'sign', 'text': 'see http://x.y'}])); no('not part of it', make([{'kind': 'model', 'model': '../../x.glb'}]))
no('not part of it', make([{'kind': 'box', 'texture': 'https:x'}])); no('missing', make([{'kind': 'model', 'model': 'assets/a.glb'}])); no('nothing uses it', make(files={'files/a.png': b'\x89PNG'})); no('does not belong', make(files={'run.exe': b'MZ'})); no('does not belong', make(files={'files/../x.png': b''}))
no('not really', make([{'kind': 'box', 'texture': 'assets/a.png'}], {'files/a.png': b'MZ'})); no('another file', make([{'kind': 'model', 'model': 'assets/a.glb'}], {'files/a.glb': glb({'buffers': [{'uri': 'https://x/y.bin'}]})})); no('picture', make(pic=b'\xff\xd8no')); no('does not know', make([{'kind': 'virus'}])); no('600 things', make([{'kind': 'box'}] * 601)); no('name', make(name=' ')); no('never does', make([{'kind': 'box', 'a': json.loads('[' * 40 + ']' * 40)}]))
no('not made by', make(objects={})); assert P.check(make(name='A\u202eB  C\n' + 'x' * 99))['name'].startswith('A B C x')

# ---------- a post, from start to end ----------
log, comments, files, perm = [], [], {'f': make()}, {'boss': 'admin', 'dan': 'read'}
def api(method, path, data=None):
    log.append((method, path, data))
    if path.startswith('/collaborators/'): return {'permission': perm.get(path.split('/')[2], 'none')}
    if path.endswith('/comments') and method == 'POST': comments.append({'user': {'login': P.BOT}, 'body': data['body']})
    if 'comments?' in path: return comments
P.api = api; url = 'https://github.com/user-attachments/files/12345/Shed.zip'
ev = lambda act, who='dan', lab=None, body=f'### Your piece\n\n[Shed.zip]({url})\n`$(rm -rf /)`', title='[Piece] Shed': {'action': act, 'sender': {'login': who}, 'label': {'name': lab} if lab else None, 'issue': {'number': 7, 'title': title, 'body': body, 'user': {'login': 'dan'}}}
go = lambda e: P.issue(e, lambda u: files['f'] if u == url else (_ for _ in ()).throw(P.Problem('wrong link')))
go(ev('opened', title='It crashes')); assert not log  # other issues are left alone
go(ev('opened')); assert 'waiting for the owner' in comments[-1]['body'] and not P.index()['pieces']
go(ev('labeled', 'dan', 'approved')); assert not P.index()['pieces'] and log[-1][:2] == ('DELETE', '/issues/7/labels/approved')  # only the owner can
files['f'] = make([{'kind': 'ball'}]); go(ev('labeled', 'boss', 'approved')); assert not P.index()['pieces'] and 'waiting for the owner' in comments[-1]['body']  # swapped after the check
go(ev('labeled', 'boss', 'approved')); ix = P.index()['pieces']; assert len(ix) == 1 and ix[0]['id'] == 'piece-7' and ix[0]['by'] == 'Dan' and os.path.exists(os.path.join(P.BOARD, 'p', 'piece-7.zip')) and log[-1][0] == 'PATCH'
comments.append({'user': {'login': 'dan'}, 'body': f"<!-- checked {P.check(make())['sha256']} -->"}); files['f'] = make(); go(ev('labeled', 'boss', 'approved')); assert P.index()['pieces'][0]['things'] == 1 and P.index()['pieces'][0]['sha256'] != P.check(make())['sha256']  # a comment that pretends to be the robot's
go(ev('labeled', 'boss', 'take down')); assert not P.index()['pieces'] and not os.path.exists(os.path.join(P.BOARD, 'p', 'piece-7.zip'))
go(ev('opened', body='no file, see https://evil.example/files/1/x.zip')); assert 'no .zip' in comments[-1]['body']
files['f'] = make(by='Crate Engine'); go(ev('edited')); assert '**Made by:** dan' in comments[-1]['body']
# ---------- the ready-made ones ----------
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pieces'); P.seed(d); n = len(glob.glob(d + '/*.zip')); assert len(P.index()['pieces']) == n >= 10; P.seed(d); assert len(P.index()['pieces']) == n
print('pieces: all good,', n, 'ready-made'); print(P.BOARD)
