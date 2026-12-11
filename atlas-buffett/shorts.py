"""Atlas Buffett - vertical 9:16 shorts (1080x1920 60fps) cut from the 4K master, each with a cold-open hook.
Per part: flash-forward hook (new Magnific VO line + payoff shot) -> rewind -> story -> freeze + next-part card.
Layout: headline on top, rounded 16:9 window, word-synced Hindi captions below.
Usage: python3 shorts.py 1 [2 ...]   (--still T  renders one frame of the part at T s to stills/)
"""
import json, os, subprocess, sys, wave
import numpy as np
import skia

HERE = os.path.dirname(os.path.abspath(__file__)); os.chdir(HERE)
MASTER = 'exports/Atlas_Warren_Buffett_4K60.mp4'
OUTD = 'exports/shorts_hook'; os.makedirs(OUTD, exist_ok=True)
W, H, FPS, SR = 1080, 1920, 60, 48000
WX, WY, WW, WH = 40, 690, 1000, 562          # video window
OFF = 1.0                                    # master video time = VO time + OFF
R = 0.45                                     # rewind length

INK, GOLD, CREAM, DIM = '#0C0B09', '#E3A93B', '#F1E7D2', '#8C826F'
def hexc(h, a=1.0):
    h = h.lstrip('#'); return skia.ColorSetARGB(int(max(0, min(1, a)) * 255), int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
def P(col, a=1.0): return skia.Paint(AntiAlias=True, Color=hexc(col, a))
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def prog(t, a, b): return clamp((t - a) / (b - a)) if b > a else float(t >= a)
def eo3(u): return 1 - (1 - u) ** 3
def eo5(u): return 1 - (1 - u) ** 5
def eio2(u): return 2 * u * u if u < .5 else 1 - (-2 * u + 2) ** 2 / 2
def eback(u, s=1.6): u -= 1; return u * u * ((s + 1) * u + s) + 1
SAMP = skia.SamplingOptions(skia.FilterMode.kLinear)

# ---------------- parts ----------------
B = [0, 30.7, 58.66, 92.62, 122.35, 154.1, 186.24, 208.02, 232.6]
FF = [17.2, 47.1, 69.4, 108.3, 138.35, 166.6, 203.3, 221.3]      # payoff shot shown during the hook
HEAD = [("$160 BILLION CHHODE,", "BACHCHON KO KUCH NAHI?"),
        ("11 SAAL KA BUFFETT", "AUR PEHLI BADI GALTI"),
        ("HARVARD NE REJECT KIYA,", "KISMAT BADAL GAYI"),
        ("GUSSE MEIN KHAREED LI", "POORI COMPANY"),
        ("DUNIYA KE SABSE BADE INVESTOR", "KA SECRET: BORING"),
        ("ARABPATI, PAR NASHTA", "McDONALD'S SE"),
        ("BACHCHON KE LIYE", "BUFFETT KA AJEEB RULE"),
        ("SABSE BADI INVESTMENT", "PAISA NAHI THI")]
HOOKS = json.load(open('audio/hooks.json'))
VOW = json.load(open('audio/vo_words.json'))

# ---------------- fonts ----------------
FD = 'fonts'
TF = {k: skia.Typeface.MakeFromFile(os.path.join(FD, f)) for k, f in {
    'anton': 'Anton.ttf', 'mono': 'CourierPrime-Bold.ttf', 'cin': 'Cinzel-ExtraBold.ttf', 'tm': 'InterTight-SemiBold.ttf'}.items()}
def font(k, s):
    f = skia.Font(TF[k], s); f.setEdging(skia.Font.Edging.kAntiAlias); f.setSubpixel(True); return f
TL = skia.textlayout
FC = TL.FontCollection(); FC.setDefaultFontManager(skia.FontMgr.New_Custom_Directory(FD))
ICU = skia.Unicode.ICU_Make()

def text(c, s, x, y, f, paint, align='c', track=0.0):
    w = f.measureText(s) + track * (len(s) - 1)
    x = x - w / 2 if align == 'c' else (x - w if align == 'r' else x)
    if not track: c.drawString(s, x, y, f, paint); return w
    for ch in s: c.drawString(ch, x, y, f, paint); x += f.measureText(ch) + track
    return w

# ---------------- captions ----------------
def clean(s):
    s = s.replace('...', '').replace('।', '').strip()
    while s and s[-1] in ',.:;': s = s[:-1]
    return s
def words_for(i):
    """caption words (text, start, end) in part-local seconds, story part only."""
    b0, b1 = B[i], B[i + 1]; out = []; skip = False
    for w in VOW:
        t = w['text']
        if t.startswith('['): skip = True
        if skip:
            if t.endswith(']'): skip = False
            continue
        s, e = w['startSeconds'] + OFF, w['endSeconds'] + OFF
        if b0 <= s < b1: out.append([t, s - b0, min(e, b1) - b0])
    return out
def chunk(words):
    """merge hyphen splits, then group into 1-3 word caption chunks."""
    m = []
    for w in words:
        if m and m[-1][0].endswith('-'): m[-1][0] += w[0]; m[-1][2] = w[2]
        else: m.append(list(w))
    chunks, cur = [], []
    for k, w in enumerate(m):
        brk = False
        if cur:
            prev = cur[-1]
            if len(cur) >= 3 or sum(len(clean(x[0])) for x in cur) + len(clean(w[0])) > 15: brk = True
            if prev[0].endswith(('...', '।', ',', '.', '?', ':')): brk = True
            if w[1] - prev[2] > 0.35: brk = True
        if brk: chunks.append(cur); cur = []
        cur.append(w)
    if cur: chunks.append(cur)
    res = []
    for j, ch in enumerate(chunks):
        a = ch[0][1] - 0.06
        nxt = chunks[j + 1][0][1] - 0.06 if j + 1 < len(chunks) else 1e9
        e = min(nxt, ch[-1][2] + 0.45)
        res.append({'a': a, 'e': e, 'w': [(clean(x[0]), x[1], x[2]) for x in ch]})
    return res

_pc = {}
def cap_para(ch_id, words, active, size):
    key = (ch_id, active, size)
    if key in _pc: return _pc[key]
    ps = TL.ParagraphStyle(); ps.setTextAlign(TL.TextAlign.kCenter)
    b = TL.ParagraphBuilder(ps, FC, ICU)
    for k, (s, _, _) in enumerate(words):
        ts = TL.TextStyle(); ts.setFontFamilies(['Mukta']); ts.setFontSize(size)
        ts.setFontStyle(skia.FontStyle(800, 5, skia.FontStyle.kUpright_Slant))
        col = GOLD if k == active else CREAM
        ts.setForegroundPaint(P(col, 1.0 if k <= max(active, 0) or active < 0 else 0.92))
        b.pushStyle(ts); b.addText(s + (' ' if k < len(words) - 1 else '')); b.pop()
    p = b.Build(); p.layout(1000); _pc[key] = p
    if len(_pc) > 400: _pc.clear()
    return p

def draw_captions(c, chunks, t, cy=1438, size=84, tag='b'):
    for j, ch in enumerate(chunks):
        if not (ch['a'] <= t < ch['e']): continue
        act = -1
        for k, (_, s, e) in enumerate(ch['w']):
            if t >= s - 0.04: act = k
        p = cap_para((tag, j), ch['w'], act, size)
        u = prog(t, ch['a'], ch['a'] + 0.17); sc = 0.84 + 0.16 * eback(u); al = clamp(u * 2.5) * (1 - prog(t, ch['e'] - 0.08, ch['e']))
        hgt = p.Height
        c.save(); c.translate(W / 2, cy); c.scale(sc, sc)
        lay = skia.Paint(); lay.setAlphaf(al)
        c.saveLayer(None, lay)
        # soft dark backing for legibility
        sh = skia.Paint(AntiAlias=True, Color=hexc(INK, 0.75), MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 22))
        c.drawRoundRect(skia.Rect.MakeXYWH(-p.LongestLine / 2 - 30, -hgt / 2 - 6, p.LongestLine + 60, hgt + 12), 30, 30, sh)
        p.paint(c, -500, -hgt / 2); c.restore(); c.restore()

# ---------------- frame sources ----------------
def reader(ss, dur):
    cmd = ['ffmpeg', '-v', 'error', '-ss', f'{ss:.3f}', '-t', f'{dur:.3f}', '-i', MASTER, '-an',
           '-vf', f'scale={WW}:{WH}:flags=lanczos,fps={FPS}', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=WW * WH * 4 * 4)
    last = None
    while True:
        buf = p.stdout.read(WW * WH * 4)
        if len(buf) < WW * WH * 4:
            while True: yield last
        last = np.frombuffer(buf, np.uint8).reshape(WH, WW, 4); yield last
def grab_range(a, b, n):
    fps = n / max(0.05, b - a)
    cmd = ['ffmpeg', '-v', 'error', '-ss', f'{a:.3f}', '-t', f'{b - a:.3f}', '-i', MASTER, '-an',
           '-vf', f'fps={fps:.5f},scale={WW // 2}:{WH // 2}', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']
    raw = subprocess.run(cmd, capture_output=True).stdout; sz = (WW // 2) * (WH // 2) * 4
    return [np.frombuffer(raw[k:k + sz], np.uint8).reshape(WH // 2, WW // 2, 4) for k in range(0, len(raw) - sz + 1, sz)]
def toimg(a): return skia.Image.fromarray(np.ascontiguousarray(a), colorType=skia.ColorType.kRGBA_8888_ColorType)

# ---------------- static layers ----------------
rng = np.random.default_rng(3)
GRAIN = []
for _ in range(6):
    n = rng.normal(0, 1, (480, 270)); g = np.clip(128 + n * 60, 0, 255).astype(np.uint8)
    a = np.dstack([g, g, g, np.full_like(g, 16)]); GRAIN.append(toimg(a))
def static_bg():
    sf = skia.Surface(W, H); c = sf.getCanvas(); c.clear(hexc(INK))
    return sf
def grads(c):
    sh = skia.GradientShader.MakeLinear([skia.Point(0, 0), skia.Point(0, 700)], [hexc(INK, 0.9), hexc(INK, 0.35)])
    c.drawRect(skia.Rect.MakeXYWH(0, 0, W, 700), skia.Paint(Shader=sh))
    sh = skia.GradientShader.MakeLinear([skia.Point(0, 1260), skia.Point(0, H)], [hexc(INK, 0.35), hexc(INK, 0.92)])
    c.drawRect(skia.Rect.MakeXYWH(0, 1260, W, H - 1260), skia.Paint(Shader=sh))

def fit_font(s, k, size, maxw):
    f = font(k, size)
    while f.measureText(s) > maxw and size > 40: size -= 2; f = font(k, size)
    return f

def arrow(c, x, y, s, paint):
    pth = skia.Path(); pth.moveTo(x, y - s * 0.5); pth.lineTo(x + s * 0.55, y); pth.lineTo(x, y + s * 0.5)
    c.drawPath(pth, skia.Paint(AntiAlias=True, Color=paint.getColor(), Style=skia.Paint.kStroke_Style, StrokeWidth=s * 0.16,
                               StrokeCap=skia.Paint.kRound_Cap, StrokeJoin=skia.Paint.kRound_Join))

# ---------------- part renderer ----------------
def plan(i):
    hd = HOOKS[i]['dur']; TH = hd + 0.15
    b0, b1 = B[i], B[i + 1]; tail = 0.0 if i == 7 else 1.4
    body0 = TH + R; total = body0 + (b1 - b0) + tail
    return dict(hd=hd, TH=TH, b0=b0, b1=b1, body0=body0, tail=tail, total=total)

def render(i, still=None):
    _pc.clear()                                   # caption cache is per part
    pl = plan(i); TH, b0, b1, body0, total = pl['TH'], pl['b0'], pl['b1'], pl['body0'], pl['total']
    ff = FF[i]
    hook_chunks = chunk([[w['text'], w['s'], w['e']] for w in HOOKS[i]['words']])
    body_chunks = chunk(words_for(i))
    for ch in body_chunks: ch['a'] += body0; ch['e'] += body0; ch['w'] = [(s, a + body0, e + body0) for s, a, e in ch['w']]
    last_word = body_chunks[-1]['w'][-1][2] if body_chunks else total
    card0 = body0 + (b1 - b0) - 0.15 if i < 7 else body_chunks[-1]['w'][-1][1] + 0.7
    l1, l2 = HEAD[i]
    f1 = fit_font(l1, 'anton', 104, 980); f2 = fit_font(l2, 'anton', 104, 980)
    kick = font('mono', 26)
    nf = int(round(total * FPS))
    # sources
    rew = grab_range(b0, ff + TH, 48)[::-1]
    src_h = reader(ff, TH + 0.1); src_b = reader(b0, (b1 - b0) + 0.1)
    frames = range(nf) if still is None else [int(still * FPS)]
    if still is not None:
        t = still
        if t < TH: src_h = reader(ff + t, 0.2)
        elif t >= body0: src_b = reader(b0 + min(t - body0, b1 - b0 - 0.02), 0.2)
    enc = None
    if still is None:
        enc = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                                '-i', f'{OUTD}/part{i + 1}.wav', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p',
                                '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart',
                                f'{OUTD}/Atlas_Buffett_Short_Part{i + 1}.mp4'], stdin=subprocess.PIPE)
    sf = skia.Surface(W, H); c = sf.getCanvas()
    last_body = None
    for fi in frames:
        t = fi / FPS
        # ---- pick window frame ----
        phase = 'hook' if t < TH else ('rew' if t < body0 else ('body' if t < body0 + (b1 - b0) else 'tail'))
        if phase == 'hook': fr = toimg(next(src_h))
        elif phase == 'rew':
            u = eio2(prog(t, TH, body0)); fr = toimg(rew[min(len(rew) - 1, int(u * (len(rew) - 1)))])
        elif phase == 'body': a = next(src_b); last_body = a if a is not None else last_body; fr = toimg(last_body)
        else:
            if last_body is None: last_body = next(src_b)
            fr = toimg(last_body)
        # ---- background: ambient blurred copy ----
        c.clear(hexc(INK))
        amb = skia.Paint(); amb.setImageFilter(skia.ImageFilters.Blur(28, 28, skia.TileMode.kClamp)); amb.setAlphaf(0.6)
        c.save(); s = H / fr.height() * 1.15; c.translate(W / 2, H / 2 - 40); c.scale(s, s)
        c.drawImage(fr, -fr.width() / 2, -fr.height() / 2, SAMP, amb); c.restore()
        c.drawRect(skia.Rect.MakeXYWH(0, 0, W, H), P(INK, 0.32))
        grads(c)
        # ---- window ----
        win_in = eo3(prog(t, 0.0, 0.32)); bump = 1 - 0.018 * (1 - eo3(prog(t, body0, body0 + 0.3))) if t >= body0 else 1.0
        ws = (1.07 - 0.07 * win_in) * bump
        tailu = prog(t, body0 + (b1 - b0), total) if phase == 'tail' else 0.0
        c.save(); c.translate(WX + WW / 2, WY + WH / 2); c.scale(ws, ws); c.translate(-WW / 2, -WH / 2)
        rr = skia.RRect.MakeRectXY(skia.Rect.MakeWH(WW, WH), 28, 28)
        shp = skia.Paint(AntiAlias=True, Color=hexc('#000000', 0.7 * win_in), MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 30))
        c.drawRRect(rr.makeOffset(0, 18) if hasattr(rr, 'makeOffset') else rr, shp)
        c.save(); c.clipRRect(rr, True)
        zin = 1.0 + 0.05 * prog(t, 0, TH) if phase == 'hook' else (1.0 + 0.035 * eo3(tailu) if phase == 'tail' else 1.0)
        c.save(); c.translate(WW / 2, WH / 2); c.scale(zin, zin)
        ip = skia.Paint(); ip.setAlphaf(win_in)
        if phase == 'rew':
            # tape rewind: jittered horizontal bands + desaturated look
            nb = 9; bh = WH / nb; sc = WW / fr.width()
            for k in range(nb):
                jx = (rng.random() - 0.5) * 34
                c.save(); c.clipRect(skia.Rect.MakeXYWH(-WW / 2, -WH / 2 + k * bh, WW, bh + 1))
                c.drawImageRect(fr, skia.Rect.MakeXYWH(-WW / 2 + jx, -WH / 2, WW, WH), SAMP, ip); c.restore()
            c.drawRect(skia.Rect.MakeXYWH(-WW / 2, -WH / 2, WW, WH), P('#1A1712', 0.35))
            for k in range(3):
                yy = -WH / 2 + rng.random() * WH
                c.drawRect(skia.Rect.MakeXYWH(-WW / 2, yy, WW, 2 + rng.random() * 4), P(CREAM, 0.25))
        else:
            c.drawImageRect(fr, skia.Rect.MakeXYWH(-WW / 2, -WH / 2, WW, WH), SAMP, ip)
        c.restore()
        if phase == 'tail':
            c.drawRect(skia.Rect.MakeWH(WW, WH), P(INK, 0.5 * eo3(tailu)))
        # flash at hook start, at body start
        fl = max(1 - prog(t, 0.0, 0.18), (1 - prog(t, body0, body0 + 0.22)) if t >= body0 else 0)
        if fl > 0: c.drawRect(skia.Rect.MakeWH(WW, WH), P('#FFF6E0', 0.55 * fl))
        if phase == 'rew' or (phase == 'hook' and t > 0.2):
            lab = 'REWIND' if phase == 'rew' else 'LATER...'
            bx, by = 26, 30
            c.drawRoundRect(skia.Rect.MakeXYWH(bx, by, 40 + font('mono', 22).measureText(lab) + 28, 42), 21, 21, P(INK, 0.72))
            if phase == 'rew':
                for k in range(2):
                    pth = skia.Path(); x0 = bx + 16 + k * 14
                    pth.moveTo(x0 + 14, by + 11); pth.lineTo(x0, by + 21); pth.lineTo(x0 + 14, by + 31); pth.close(); c.drawPath(pth, P(GOLD))
            else:
                c.drawCircle(bx + 24, by + 21, 7, P(GOLD, 0.5 + 0.5 * abs(np.sin(t * 5))))
            text(c, lab, bx + 54, by + 29, font('mono', 22), P(CREAM), 'l', 2)
        c.restore()
        c.drawRRect(rr, skia.Paint(AntiAlias=True, Color=hexc(GOLD, 0.35 * win_in), Style=skia.Paint.kStroke_Style, StrokeWidth=2))
        c.restore()
        # ---- progress bar ----
        py = WY + WH + 26
        c.drawRoundRect(skia.Rect.MakeXYWH(WX, py, WW, 5), 3, 3, P(DIM, 0.28))
        c.drawRoundRect(skia.Rect.MakeXYWH(WX, py, WW * clamp(t / total), 5), 3, 3, P(GOLD, 0.95))
        # ---- headline ----
        ku = prog(t, 0.05, 0.5)
        text(c, f'ATLAS  ·  WARREN BUFFETT  ·  PART {i + 1}/8', W / 2, 360, kick, P(GOLD, ku), 'c', 3 + 8 * (1 - eo5(ku)))
        c.drawRect(skia.Rect.MakeXYWH(W / 2 - 60 * eo3(ku), 382, 120 * eo3(ku), 2), P(GOLD, 0.6 * ku))
        for k, (s_, f_, col, y, t0) in enumerate([(l1, f1, CREAM, 512, 0.12), (l2, f2, GOLD, 628, 0.32)]):
            u = prog(t, t0, t0 + 0.45)
            if u <= 0: continue
            ch = f_.getMetrics().fCapHeight
            c.save(); c.clipRect(skia.Rect.MakeXYWH(0, y - ch * 1.35, W, ch * 1.6))
            text(c, s_, W / 2, y + (1 - eo5(u)) * ch * 1.4, f_, P(col)); c.restore()
        # ---- captions ----
        if t < TH + 0.1: draw_captions(c, hook_chunks, t, size=100, tag='h')
        elif t < card0: draw_captions(c, body_chunks, t, size=84, tag='b')
        # ---- end card ----
        if t >= card0:
            u = prog(t, card0, card0 + 0.45)
            c.save(); c.translate(W / 2, 1420); sc = 0.85 + 0.15 * eback(u); c.scale(sc, sc)
            al = clamp(u * 2)
            if i < 7:
                big = font('anton', 74); lab = f'PART {i + 2}'
                tw_ = big.measureText(lab) + 120
                c.drawRoundRect(skia.Rect.MakeXYWH(-tw_ / 2, -62, tw_, 100), 50, 50, P(GOLD, al))
                text(c, lab, -34, 13, big, P(INK, al))
                arrow(c, tw_ / 2 - 66 + 8 * np.sin(t * 6), -12, 36, P(INK, al))
                sm = font('tm', 34); nl = HEAD[i + 1][0] + ' ' + HEAD[i + 1][1]
                sm = fit_font(nl, 'tm', 34, 960)
                text(c, 'AGLE PART MEIN', 0, 100, font('mono', 26), P(DIM, al), 'c', 4)
                text(c, nl, 0, 150, sm, P(CREAM, al))
            else:
                big = font('anton', 80)
                text(c, 'FOLLOW ATLAS', 0, 10, big, P(GOLD, al))
                text(c, 'REAL STORIES. REAL MONEY.', 0, 70, font('mono', 28), P(CREAM, al * 0.8), 'c', 5)
            c.restore()
        # ---- grain ----
        c.drawImageRect(GRAIN[fi % 6], skia.Rect.MakeWH(W, H), SAMP, skia.Paint())
        img = sf.makeImageSnapshot()
        if still is not None:
            os.makedirs('stills', exist_ok=True); img.save(f'stills/short{i + 1}_{still:.2f}.jpg', skia.kJPEG); return
        enc.stdin.write(img.toarray(colorType=skia.ColorType.kRGBA_8888_ColorType).tobytes())
    enc.stdin.close(); enc.wait()

# ---------------- audio ----------------
def load(path, ss=None, dur=None):
    cmd = ['ffmpeg', '-v', 'error'] + (['-ss', f'{ss:.3f}'] if ss is not None else []) + (['-t', f'{dur:.3f}'] if dur else []) + \
          ['-i', path, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, np.float32).reshape(-1, 2).copy()
def db(x): return 10 ** (x / 20)
def place(bus, clip, t, g=0.0):
    i0 = int(round(t * SR)); j = min(len(bus), i0 + len(clip))
    if j > i0: bus[i0:j] += clip[:j - i0] * db(g)
def ramp(x, fi=0.0, fo=0.0):
    x = x.copy(); n = len(x)
    if fi: k = min(n, int(fi * SR)); x[:k] *= np.linspace(0, 1, k)[:, None]
    if fo: k = min(n, int(fo * SR)); x[n - k:] *= np.linspace(1, 0, k)[:, None]
    return x

def audio(i):
    pl = plan(i); TH, b0, b1, body0, total = pl['TH'], pl['b0'], pl['b1'], pl['body0'], pl['total']
    N = int(total * SR) + SR // 10; bus = np.zeros((N, 2), np.float32)
    hv = np.load(f'audio/hook{i + 1}.npy'); hv = np.stack([hv, hv], -1)
    place(bus, hv, 0.06, -2.0)
    # hook bed: score from the payoff moment, ducked under the hook VO
    mu = load('music/score.mp3', FF[i], TH + R); place(bus, ramp(mu, 0.25, 0.3), 0.0, -19)
    place(bus, load('sfx/impact_a.mp3'), 0.0, -9)
    # rewind: the story audio reversed and squeezed into R seconds + whoosh
    seg = load('mix_raw.wav', b0, (FF[i] + TH) - b0)[::-1]
    idx = np.linspace(0, len(seg) - 1, int(R * SR)).astype(int)
    rw = ramp(seg[idx] * 0.55, 0.06, 0.12); place(bus, rw, TH, -4)
    place(bus, load('sfx/sfx_whoosh2.mp3'), TH - 0.15, -12)
    # story
    body = load('mix_raw.wav', b0, b1 - b0); place(bus, ramp(body, 0.03, 0.0 if pl['tail'] else 0.4), body0)
    place(bus, load('sfx/sfx_impact3.mp3'), body0, -15)
    # freeze tail: music continues, low hit, fade
    if pl['tail']:
        tm = load('music/score.mp3', b1, pl['tail'] + 0.2); place(bus, ramp(tm, 0.08, 0.6), body0 + (b1 - b0) - 0.05, -13)
        place(bus, load('sfx/impact_b.mp3'), body0 + (b1 - b0), -14)
    bus = bus[:int(total * SR)] * db(6.94)
    bus = np.tanh(bus * 0.95) / 0.95
    bus = ramp(bus, 0.0, 0.25)
    with wave.open(f'{OUTD}/part{i + 1}.wav', 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(bus, -0.89, 0.89) * 32767).astype(np.int16).tobytes())

if __name__ == '__main__':
    args = sys.argv[1:]
    if args and args[0] == '--still':
        i = int(args[1]) - 1
        for tt in args[2].split(','): render(i, still=float(tt))
        sys.exit()
    if args and args[0] == '--plan':
        for i in range(8): p = plan(i); print(i + 1, round(p['total'], 2), 'hook', round(p['TH'], 2))
        sys.exit()
    if args and args[0] == '--remux':
        for a in args[1:]:
            i = int(a) - 1; audio(i); f = f'{OUTD}/Atlas_Buffett_Short_Part{i + 1}.mp4'
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', f, '-i', f'{OUTD}/part{i + 1}.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
                            '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', f + '.tmp.mp4'], check=True)
            os.replace(f + '.tmp.mp4', f); print('REMUXED', i + 1)
        sys.exit()
    for a in args:
        i = int(a) - 1; audio(i); render(i); print('DONE', i + 1, flush=True)
