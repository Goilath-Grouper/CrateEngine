"""Looks after the pieces people share. Runs on GitHub, from .github/workflows/pieces.yml.

  pieces.py issue     checks the file in an issue, and publishes it once the owner puts the label "approved" on it
  pieces.py seed DIR  puts the ready-made pieces in, and makes the labels
  pieces.py check F   checks one file here

Nothing in an issue is trusted: its text is only searched for one link, the file is only read, never run, and the
picture is drawn again from scratch. Only someone who can change the repository can approve.
"""
import hashlib, io, json, os, re, struct, sys, time, urllib.error, urllib.request, zipfile

REPO = os.environ.get('GITHUB_REPOSITORY', 'Goilath-Grouper/CrateEngine')
API, TOKEN = os.environ.get('GITHUB_API_URL', 'https://api.github.com'), os.environ.get('GITHUB_TOKEN', '')
BOARD = os.environ.get('BOARD', 'board')  # the pieces branch, checked out
MOST, BOT = 25 << 20, 'github-actions[bot]'
LINK = re.compile(r'https://github\.com/(?:user-attachments/files/\d+|' + re.escape(REPO) + r'/files/\d+)/[\w.%-]{1,120}\.zip')
KINDS = {'cars', 'tracks', 'buildings', 'scenery', 'people', 'action', 'other'}
THINGS = set('box ball cylinder cone ramp loop sign model car startree trafficlight player person road terrain water light zone effect'.split())
PATH, PLAIN = re.compile(r'(lib/[\w-]+\.glb|assets/[^/\\]+)'), re.compile(r'[a-z]{0,20}')
NAME = re.compile(r'files/([^/\\:*?"<>|\x00-\x1f]{1,100}\.(glb|png|jpe?g|webp|gif|mp3|wav|ogg|m4a))', re.I)
MAGIC = {'glb': [b'glTF'], 'png': [b'\x89PNG'], 'jpg': [b'\xff\xd8'], 'jpeg': [b'\xff\xd8'], 'webp': [b'RIFF'], 'gif': [b'GIF8'], 'wav': [b'RIFF'], 'ogg': [b'OggS'], 'mp3': [b'ID3', b'\xff\xfb', b'\xff\xf3', b'\xff\xf2'], 'm4a': []}


class Problem(Exception):
    pass


def words(s, most):
    s = ' '.join(re.sub(r'[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]', ' ', str(s or '')).split())
    return s[:most].strip()


def outside(s):
    s = s.lower()
    return '://' in s or s.startswith('//') or 'javascript:' in s or s.startswith('data:')


def glb(b, n):
    try:
        kind, ver, size = struct.unpack('<4sII', b[:12])
        ln, t = struct.unpack('<I4s', b[12:20])
        j = json.loads(b[20:20 + ln])
        assert ver == 2 and t == b'JSON'
    except Exception:
        raise Problem(f'{n} is not a model that can be read')
    for k in ('buffers', 'images'):
        for x in j.get(k) or []:
            if isinstance(x, dict) and x.get('uri') and not str(x['uri']).startswith('data:'):
                raise Problem(f'{n} needs another file or a web address')


def check(b):
    """Everything about a piece, or a Problem that says what's wrong in plain words."""
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 40_000_000
    if len(b) > MOST:
        raise Problem('the file is bigger than 25 MB')
    try:
        z = zipfile.ZipFile(io.BytesIO(b))
        infos = z.infolist()
    except Exception:
        raise Problem('the file is not a .zip that can be opened')
    if len(infos) > 80 or sum(i.file_size for i in infos) > 200 << 20:
        raise Problem('there is too much in the file')
    files = {}
    for i in infos:
        if i.filename in files:
            raise Problem('the same file is in it twice')
        if i.filename not in ('piece.json', 'picture.jpg') and not NAME.fullmatch(i.filename):
            raise Problem(f'{words(i.filename, 60)} does not belong in a piece')
        if i.flag_bits & 1:
            raise Problem('the file has a password')
        with z.open(i) as f:
            files[i.filename] = x = f.read((100 << 20) + 1)
        if len(x) > 100 << 20:
            raise Problem('one of the files in it is too big')
    try:
        m = json.loads(files['piece.json'])
        objs = m['objects']
        assert isinstance(objs, list) and objs and all(isinstance(o, dict) for o in objs)
    except Exception:
        raise Problem('it was not made by Share online in Crate Engine')
    if len(objs) > 600:
        raise Problem('it has more than 600 things in it')
    used, texts = set(), []

    def walk(k, v, deep=0):
        if deep > 12:
            raise Problem('it is put together in a way that Crate Engine never does')
        if isinstance(v, dict):
            for a, c in v.items():
                walk(a, c, deep + 1)
        elif isinstance(v, list):
            for c in v:
                walk(k, c, deep + 1)
        elif isinstance(v, str):
            if outside(v):
                raise Problem('it has a web address in it')
            if k == 'model' and v and not PATH.fullmatch(v) or k == 'texture' and not PATH.fullmatch(v) and not PLAIN.fullmatch(v):
                raise Problem('it uses a file that is not part of it')
            if v.startswith('assets/'):
                used.add(v[7:])
            if len(v) > 600_000:
                raise Problem('one of its texts is far too long')
            if k in ('text', 'groupName', 'name') and v.strip():
                texts.append(words(v, 80))

    count = {}
    for o in objs:
        if o.get('kind') not in THINGS:
            raise Problem('it has something in it that Crate Engine does not know')
        if str(o.get('script') or '').strip():
            raise Problem('it has a script in it. Shared pieces use rules, not scripts')
        count[o['kind']] = count.get(o['kind'], 0) + 1
        walk('', o)
    walk('', m.get('sounds') or [])
    have = {n[6:] for n in files if n.startswith('files/')}
    if used - have:
        raise Problem(f'{words(sorted(used - have)[0], 60)} is missing from it')
    if have - used:
        raise Problem(f'{words(sorted(have - used)[0], 60)} is in it, but nothing uses it')
    for n, x in files.items():
        if n.startswith('files/'):
            ext = n.rsplit('.', 1)[1].lower()
            if MAGIC[ext] and not any(x.startswith(q) for q in MAGIC[ext]):
                raise Problem(f'{words(n[6:], 60)} is not really a .{ext} file')
            if ext == 'glb':
                glb(x, words(n[6:], 60))
    try:
        p = Image.open(io.BytesIO(files['picture.jpg']))
        p.load()
        p = p.convert('RGB')
        p.thumbnail((640, 400))
        pic = io.BytesIO()
        p.save(pic, 'JPEG', quality=84)
    except Exception:
        raise Problem('its picture is missing or damaged')
    name = words(m.get('name'), 40)
    if not name or outside(name) or outside(str(m.get('about') or '')):
        raise Problem('it needs a name, and no web addresses')
    return {'name': name, 'about': words(m.get('about'), 240), 'kind': m.get('kind') if m.get('kind') in KINDS else 'other', 'by': words(m.get('by'), 30), 'things': len(objs), 'count': count, 'size': len(b), 'sha256': hashlib.sha256(b).hexdigest(), 'pic': pic.getvalue(), 'texts': list(dict.fromkeys(texts))[:30], 'files': sorted(have)}


# ---- the collection ----
def index():
    try:
        with open(os.path.join(BOARD, 'index.json'), encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return {'pieces': []}


def save(ix):
    os.makedirs(BOARD, exist_ok=True)
    with open(os.path.join(BOARD, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(ix, f, ensure_ascii=False, indent=1)


def publish(i, b, m, by, at):
    os.makedirs(os.path.join(BOARD, 'p'), exist_ok=True)
    with open(os.path.join(BOARD, 'p', i + '.zip'), 'wb') as f:
        f.write(b)
    with open(os.path.join(BOARD, 'p', i + '.jpg'), 'wb') as f:
        f.write(m['pic'])
    ix = index()
    ix['pieces'] = [{'id': i, 'name': m['name'], 'about': m['about'], 'kind': m['kind'], 'by': by, 'things': m['things'], 'size': m['size'], 'sha256': m['sha256'], 'at': at}] + [p for p in ix['pieces'] if p['id'] != i]
    save(ix)


def drop(i):
    ix = index()
    was = len(ix['pieces'])
    ix['pieces'] = [p for p in ix['pieces'] if p['id'] != i]
    save(ix)
    for e in ('.zip', '.jpg'):
        try:
            os.remove(os.path.join(BOARD, 'p', i + e))
        except FileNotFoundError:
            pass
    return len(ix['pieces']) < was


# ---- GitHub ----
def api(method, path, data=None):
    q = urllib.request.Request(API + '/repos/' + REPO + path, method=method, data=None if data is None else json.dumps(data).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'Accept': 'application/vnd.github+json', 'User-Agent': 'crate-engine-pieces'})
    with urllib.request.urlopen(q, timeout=60) as r:
        b = r.read()
    return json.loads(b) if b else None


def label(n, name, on=True):
    try:
        api('POST', f'/issues/{n}/labels', {'labels': [name]}) if on else api('DELETE', f'/issues/{n}/labels/' + urllib.request.quote(name))
    except urllib.error.HTTPError as e:
        if on or e.code != 404:
            raise


def download(u):
    class Stay(urllib.request.HTTPRedirectHandler):  # only GitHub's own storage
        def redirect_request(self, req, fp, code, msg, headers, new):
            h = urllib.request.urlparse(new)
            if h.scheme != 'https' or not (h.hostname == 'github.com' or h.hostname.endswith('.githubusercontent.com') or h.hostname.endswith('.amazonaws.com')):
                raise Problem('the file is somewhere else')
            return super().redirect_request(req, fp, code, msg, headers, new)
    try:
        with urllib.request.build_opener(Stay).open(urllib.request.Request(u, headers={'User-Agent': 'crate-engine-pieces'}), timeout=120) as r:
            b = r.read(MOST + 1)
    except (urllib.error.URLError, TimeoutError):
        raise Problem('the file could not be downloaded')
    if len(b) > MOST:
        raise Problem('the file is bigger than 25 MB')
    return b


def safe(s):  # text from a stranger, shown in a comment
    return re.sub(r'([\\`*_{}\[\]()#+!|<>@~-])', r'\\\1', s)


def issue(ev, get=download):
    it, act = ev['issue'], ev['action']
    n, i = it['number'], f"piece-{it['number']}"
    if it.get('pull_request') or not it['title'].startswith('[Piece]'):
        return
    lab = (ev.get('label') or {}).get('name')
    say = lambda t: api('POST', f'/issues/{n}/comments', {'body': t})
    if act == 'labeled':
        if lab not in ('approved', 'take down'):
            return
        who = ev['sender']['login']
        if api('GET', f'/collaborators/{who}/permission').get('permission') not in ('admin', 'write'):
            return label(n, lab, False)
        if lab == 'take down':
            gone = drop(i)
            say('This piece is no longer in the collection. Copies that people already have stay with them.' if gone else 'This piece was not in the collection.')
            label(n, 'approved', False)
            return
    found = LINK.findall(it.get('body') or '')
    try:
        if not found:
            raise Problem('there is no .zip in the post. Edit it, and drag the file from your Pieces to share folder into the box')
        b = get(found[0])
        m = check(b)
    except Problem as e:
        say(f'This piece can\'t be added yet: {safe(str(e))}.\n\nEdit the post to put in a new file, and I\'ll look again.')
        return label(n, 'approved', False) if act == 'labeled' else label(n, 'piece')
    by = m['by'] if m['by'] and m['by'].lower() not in ('crate engine', 'goilath-grouper') else it['user']['login']
    mark = f"<!-- checked {m['sha256']} -->"
    if act != 'labeled':
        rows = ', '.join(f'{c} {k}' for k, c in sorted(m['count'].items(), key=lambda x: -x[1]))
        say(f"{mark}\nThe file is fine, and it's waiting for the owner.\n\n- **Name:** {safe(m['name'])}\n- **About:** {safe(m['about']) or 'nothing'}\n- **Made by:** {safe(by)}\n- **Kind:** {m['kind']}\n- **In it:** {rows}\n- **Its own files:** {safe(', '.join(m['files'])) or 'none'}\n- **Words in it:** {safe('; '.join(m['texts'])) or 'none'}\n\nOwner: to see it first, save the .zip and drop it on Crate Engine. Then put the label **approved** on this post, and it joins the collection.")
        label(n, 'piece')
        return label(n, 'approved', False)
    old = [c for c in api('GET', f'/issues/{n}/comments?per_page=100') if c['user']['login'] == BOT and '<!-- checked ' in c['body']]
    if not old or mark not in old[-1]['body']:
        say('The file changed after I checked it, so I haven\'t added it. Look at it again below, then put the label back.')
        ev = {**ev, 'action': 'edited'}
        return issue(ev, get)
    publish(i, b, m, by, time.strftime('%Y-%m-%d', time.gmtime()))
    say('It\'s in. Everyone with Crate Engine can find it now, under Add, Find pieces online. It can take a few minutes to show up.\n\nOwner: the label **take down** removes it again.')
    api('PATCH', f'/issues/{n}', {'state': 'closed', 'state_reason': 'completed'})


def seed(d):
    for name, color, about in [('piece', '19c2b0', 'A piece someone wants to share'), ('approved', '2f8f5b', 'Adds this piece to the collection'), ('take down', 'b3121d', 'Takes this piece out of the collection')]:
        try:
            api('POST', '/labels', {'name': name, 'color': color, 'description': about})
        except urllib.error.HTTPError as e:
            if e.code != 422:  # it's there already
                raise
    ix = index()
    known = {p['id']: p['sha256'] for p in ix['pieces']}
    for f in sorted(os.listdir(d), reverse=True):
        if f.endswith('.zip'):
            b = open(os.path.join(d, f), 'rb').read()
            m, i = check(b), 'crate-' + f[:-4].lower()
            if known.get(i) != m['sha256']:
                publish(i, b, m, 'Crate Engine', time.strftime('%Y-%m-%d', time.gmtime()))
                print('added', i)
    if not os.path.exists(os.path.join(BOARD, 'index.json')):
        save(ix)


if __name__ == '__main__':
    if sys.argv[1] == 'check':
        m = check(open(sys.argv[2], 'rb').read())
        print({k: v for k, v in m.items() if k != 'pic'})
    elif sys.argv[1] == 'seed':
        seed(sys.argv[2])
    elif sys.argv[1] == 'issue':
        with open(os.environ['GITHUB_EVENT_PATH'], encoding='utf-8') as f:
            issue(json.load(f))
