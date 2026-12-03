"""Jalsara 2.0 'No launch party' reel: fast-paced talking-head edit with animated-text cards in place of B-roll.
9:16, 1080x1920 @ 60 fps (upscaled to 4K60 at the end).
  python3 edit.py --src DIR --out out.mp4 [--start s --end s] [--stills t1,t2,...]
DIR holds clip01..clip09.mp4 from the Google Photos album (order = capture time).
"""
import argparse, math, os, random, subprocess, sys
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FD1 = os.path.join(os.path.dirname(ROOT), 'tfs-promo', 'fonts')
FD2 = os.path.join(os.path.dirname(ROOT), 'tfs-promo', 'film', 'fonts')
FONTS = {'anton': os.path.join(FD1, 'Anton.ttf'), 'play': os.path.join(FD1, 'PlayfairDisplay-XBoldItalic.ttf'),
         'playi': os.path.join(FD2, 'PlayfairDisplay-Italic.ttf'), 'inter': os.path.join(FD1, 'Inter-ExtraBold.ttf'),
         'interm': os.path.join(FD1, 'Inter-Medium.ttf'), 'cinzel': os.path.join(FD2, 'Cinzel-ExtraBold.ttf'),
         'mono': os.path.join(FD2, 'CourierPrime-Bold.ttf')}
W, H, FPS = 1080, 1920, 60
CREAM, GOLD, TERRA, DEEP, RED, INK = '#F6EBDD', '#E9C48E', '#C8643B', '#1C0E09', '#E0342B', '#120806'
SRC = None
LOWRES = {'04'}                 # clips that only exist at 320x568 (album copy)

def rgb(h, a=255):
    h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

# ---------------------------------------------------------------- easing
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def prog(t, a, b): return clamp((t - a) / (b - a)) if b > a else float(t >= a)
def lerp(a, b, u): return a + (b - a) * u
def eo3(u): return 1 - (1 - u) ** 3
def eo5(u): return 1 - (1 - u) ** 5
def eback(u, s=1.7): u -= 1; return 1 + (s + 1) * u ** 3 + s * u ** 2

# ---------------------------------------------------------------- edit decision list (audio pieces)
# (key, clip, src_in, src_out, gap_after)
PIECES = [
    ('A1', '01', 3.27, 6.36, 0.0),   # For the past few months we have been hyping up the Project B
    ('A2', '01', 7.08, 8.06, 0.0),   # and honestly we
    ('A3', '01', 8.30, 11.93, 0.0),  # have planned a very big event just like the current trend in Ratlam
    ('A4', '01', 12.52, 13.50, 0.0), # Red carpet
    ('A5', '01', 14.34, 15.16, 0.0), # big invites
    ('A6', '01', 15.40, 16.22, 0.0), # and everything
    ('A7', '01', 16.72, 17.16, 0.0), # but
    ('A8', '01', 17.78, 18.70, 0.14),# we can't do it.
    ('B1', '02', 0.33, 0.70, 0.04),  # Why?
    ('B2', '02', 1.10, 3.56, 0.0),   # Because the exact day our renovation finished.
    ('B3', '02', 3.88, 5.86, 0.0),   # We were already packed with back-to-back
    ('B4', '02', 6.27, 8.20, 0.0),   # bookings of rooms and events.
    ('C1', '03', 8.58, 12.16, 0.0),  # Before we could block a date for our relaunch party,
    ('C2', '03', 12.58, 13.70, 0.08),# you guys booked us out.
    ('D1', '04h', 0.22, 1.00, 0.0),  # And honestly,            (HQ Drive take)
    ('D2', '04h', 1.24, 2.86, 0.06), # we wouldn't want it any other way
    ('D3', '04', 3.82, 6.38, 0.0),   # because serving our guests will always come before
    ('D4', '04', 6.84, 8.52, 0.10),  # throwing a party for ourselves.
    ('E1', '05', 12.86, 16.22, 0.0), # So consider this official, Jalsara Project B is live.
    ('F1', '06', 1.74, 5.58, 0.0),   # Brand new interior, all new menu, upgraded comfort and
    ('F2', '06', 6.03, 7.40, 0.0),   # whole new experience
    ('F3', '07', 0.62, 2.12, 0.06),  # All open and running right now.
    ('G1', '08', 0.86, 4.18, 0.0),   # No grand party needed when you already have the love of Ratlam.
    ('G2', '08', 4.78, 6.78, 0.0),   # Come experience the new Jalsara today.
]
P = {}
_t = 0.0
for k, c, a, b, g in PIECES:
    P[k] = (c, a, b, _t); _t += (b - a) + g
VO_END = _t
END = VO_END + 1.45
def ot(k, s): c, a, b, o = P[k]; return o + (s - a)
def po(k): return P[k][3]

# face focus point (normalised x, y of the face in the source) per clip
FOCUS = {'01': (0.49, 0.31), '02': (0.50, 0.42), '03': (0.44, 0.41), '04': (0.52, 0.41), '04h': (0.55, 0.43), '05': (0.50, 0.68),
         '06': (0.58, 0.38), '07': (0.55, 0.39), '08': (0.50, 0.36), '09': (0.5, 0.5)}

# shots: (t0, t1, kind, opts)
def face(k, s, t0=None, t1=None, src=None, **kw):
    c, a, b, o = P[k]
    t0 = o if t0 is None else t0
    return (t0, t1, 'face', dict(clip=c, src=(a + (t0 - o)) if src is None else src, scale=s, **kw))
SHOTS = [
    (0.0, None, 'flash', dict(clip='09', src=0.05, speed=6.35 / (P['A1'][2] - P['A1'][1]))),
    face('A2', 1.0),
    face('A3', 1.16),
    (ot('A3', 9.26), None, 'card', dict(name='event', bg=('blur', '01', 9.26))),
    (po('A4'), None, 'card', dict(name='carpet', bg='deep')),
    (po('A5'), None, 'card', dict(name='invites', bg='cream')),
    (po('A6'), None, 'card', dict(name='show', bg='deep')),
    face('A7', 1.30),
    face('A8', 1.30, stamp=True),
    (po('B1'), None, 'card', dict(name='why', bg='gold')),
    face('B2', 1.0, bar=True),
    face('B3', 1.22),
    (ot('B3', 5.12), None, 'card', dict(name='calendar', bg='cream')),
    face('C1', 1.95, ty=0.36),
    (ot('C1', 10.44), None, 'card', dict(name='party', bg='deep')),
    (po('C2'), None, 'card', dict(name='booked', bg='terra')),
    face('D1', 1.0),
    face('D2', 1.20),
    (po('D3'), None, 'card', dict(name='guests', bg=('blur', '04', 3.82))),
    face('E1', 1.45, ty=0.47),
    (ot('E1', 14.42), None, 'card', dict(name='live', bg='deep')),
    (po('F1'), None, 'card', dict(name='checklist', bg='list')),
    face('F3', 1.0, neon=True),
    face('G1', 1.0, love=True),
    face('G2', 1.20),
    (ot('G2', 5.62), None, 'card', dict(name='end', bg='deep')),
]
SHOTS = [(s[0], (SHOTS[i + 1][0] if i + 1 < len(SHOTS) else END), s[2], s[3]) for i, s in enumerate(SHOTS)]

# checklist items: (label, out time) and their background footage (clip, src)
# (only tripod-steady stretches: clip05 5-10 s is a hand-held pan, clip06 after 9.3 s is the camera being picked up)
LIST = [('BRAND NEW INTERIORS', ot('F1', 1.80), ('01', 1.60)),
        ('ALL-NEW MENU', ot('F1', 3.18), ('05', 3.00)),
        ('UPGRADED COMFORT', ot('F1', 4.30), ('06', 0.05)),
        ('A WHOLE NEW EXPERIENCE', ot('F2', 6.06), ('03', 0.30))]

# captions on face shots: per piece, chunks of (word, src time, keep-highlight)
CAPS = [
    ('A2', [[('AND', 7.125), ('HONESTLY', 7.34, 1), ('WE', 7.82)]]),
    ('A3', [[('HAVE', 8.40), ('PLANNED', 8.66, 1), ('A', 8.98)]]),
    ('A7', [[('BUT…', 16.76, 1)]]),
    ('B2', [[('BECAUSE', 1.12), ('THE', 1.40), ('EXACT', 1.60), ('DAY', 2.04, 1), ('OUR', 2.30)]]),
    ('B3', [[('WE', 3.92), ('WERE', 4.08), ('ALREADY', 4.24)], [('PACKED', 4.64, 1), ('WITH', 4.94)]]),
    ('C1', [[('BEFORE', 8.62), ('WE', 8.94), ('COULD', 9.16)], [('BLOCK', 9.40, 1), ('A', 9.76), ('DATE', 9.98, 1), ('FOR', 10.20)]]),
    ('D1', [[('AND', 0.24), ('HONESTLY,', 0.40, 1)]]),
    ('D2', [[('WE', 1.26), ("WOULDN'T", 1.38), ('WANT', 1.72), ('IT', 1.94)], [('ANY', 2.14, 1), ('OTHER', 2.36, 1), ('WAY', 2.62, 1)]]),
    ('E1', [[('SO', 12.92), ('CONSIDER', 13.14)], [('THIS', 13.52), ('OFFICIAL.', 13.80, 1)]]),
    ('F3', [[('ALL', 0.66), ('OPEN', 0.82, 1), ('AND', 1.14), ('RUNNING', 1.30, 1)], [('RIGHT', 1.50), ('NOW.', 1.76, 1)]]),
    ('G1', [[('NO', 0.90), ('GRAND', 1.12), ('PARTY', 1.38, 1), ('NEEDED', 1.68)], [('WHEN', 1.96), ('YOU', 2.24), ('ALREADY', 2.44), ('HAVE', 2.80)]]),
    ('G2', [[('COME', 4.82), ('EXPERIENCE', 5.0, 1)]]),
]
CAP_CHUNKS = []   # (t_show, t_hide, [(word, t, hl)])
for k, chunks in CAPS:
    sh = next(s for s in SHOTS if s[2] == 'face' and s[0] <= ot(k, chunks[0][0][1]) + 1e-6 < s[1])
    for i, ch in enumerate(chunks):
        ws = [(w[0], ot(k, w[1]), len(w) > 2) for w in ch]
        t_show = ws[0][1] - 0.04
        t_hide = (ot(k, chunks[i + 1][0][1]) - 0.04) if i + 1 < len(chunks) else sh[1]
        CAP_CHUNKS.append((t_show, t_hide, ws))
# love-of-Ratlam graphic takes over from captions on G1
LOVE_T = ot('G1', 3.06)
CAP_CHUNKS = [(a, min(b, LOVE_T) if a < LOVE_T < b else b, ws) for a, b, ws in CAP_CHUNKS]
BAR_T = ot('B2', 2.62)
CAP_CHUNKS = [(a, min(b, BAR_T) if a < BAR_T < b else b, ws) for a, b, ws in CAP_CHUNKS]

# ---------------------------------------------------------------- text tiles
@lru_cache(maxsize=None)
def F(k, size): return ImageFont.truetype(FONTS[k], int(size))

@lru_cache(maxsize=6000)
def tile(s, fk, size, col, stroke=0, scol=None, track=0):
    f = F(fk, size)
    if track:
        ws = [f.getlength(ch) for ch in s]; tw = int(sum(ws) + track * (len(s) - 1)) + 4
    else:
        tw = int(f.getlength(s)) + 4
    asc, desc = f.getmetrics()
    pad = 10 + stroke
    im = Image.new('RGBA', (tw + 2 * pad, asc + desc + 2 * pad), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if track:
        x = pad
        for ch, cw in zip(s, ws):
            d.text((x, pad), ch, font=f, fill=rgb(col), stroke_width=stroke, stroke_fill=rgb(scol) if scol else None); x += cw + track
    else:
        d.text((pad, pad), s, font=f, fill=rgb(col), stroke_width=stroke, stroke_fill=rgb(scol) if scol else None)
    bb = im.getbbox() or (0, 0, 1, 1)
    # crop horizontally to ink, keep vertical metrics (so lines share a baseline)
    return im.crop((bb[0], 0, bb[2], im.height))

@lru_cache(maxsize=3000)
def shadow(s, fk, size, r=14, a=0.55, col='#000000', track=0):
    t = tile(s, fk, size, '#FFFFFF', track=track)
    al = t.getchannel('A')
    pad = r * 3
    big = Image.new('L', (t.width + 2 * pad, t.height + 2 * pad), 0); big.paste(al, (pad, pad))
    big = big.filter(ImageFilter.GaussianBlur(r)).point(lambda v: int(v * a))
    sh = Image.new('RGBA', big.size, rgb(col)); sh.putalpha(big)
    return sh, pad

def paste(fr, im, cx, cy, alpha=1.0, scale=1.0, rot=0.0):
    """paste RGBA tile centred at (cx, cy)"""
    if alpha <= 0.003: return
    if abs(scale - 1) > 1e-3:
        im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.BICUBIC)
    if rot: im = im.rotate(rot, Image.BICUBIC, expand=True)
    if alpha < 0.999:
        a = im.getchannel('A').point(lambda v, k=alpha: int(v * k)); im = im.copy(); im.putalpha(a)
    fr.paste(im, (int(round(cx - im.width / 2)), int(round(cy - im.height / 2))), im)

def text(fr, s, fk, size, col, cx, cy, alpha=1.0, scale=1.0, rot=0.0, sh=0.5, stroke=0, scol=None, track=0, shr=14):
    if sh > 0:
        st, pad = shadow(s, fk, size, shr, sh, track=track)
        paste(fr, st, cx, cy + 6 * scale, alpha, scale, rot)
    paste(fr, tile(s, fk, size, col, stroke, scol, track), cx, cy, alpha, scale, rot)

def tw(s, fk, size, track=0): return tile(s, fk, size, '#FFFFFF', track=track).width

def fit(s, fk, size, maxw):
    while tw(s, fk, size) > maxw and size > 20: size -= 2
    return size

# ---------------------------------------------------------------- backgrounds
def _grain(seed, amt):
    r = np.random.default_rng(seed).normal(0, amt, (H // 2, W // 2)).astype(np.float32)
    return np.kron(r, np.ones((2, 2), np.float32))[:, :, None]

def _arches(d, col, a, cx=W / 2, top=360, ws=(860, 700, 540), lw=3):
    for i, w in enumerate(ws):
        x0, x1 = cx - w / 2, cx + w / 2; y0 = top + i * 80; y1 = H + 40
        d.arc((x0, y0, x1, y0 + w), 180, 360, fill=rgb(col, a), width=lw)
        d.line((x0, y0 + w / 2, x0, y1), fill=rgb(col, a), width=lw)
        d.line((x1, y0 + w / 2, x1, y1), fill=rgb(col, a), width=lw)

def _radial(c0, c1, cx, cy, r):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u = np.clip(np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r, 0, 1)[:, :, None] ** 1.3
    a = np.array(rgb(c0)[:3], np.float32); b = np.array(rgb(c1)[:3], np.float32)
    return a * (1 - u) + b * u

def make_bgs():
    bgs = {}
    for name, (c0, c1, arc, aa) in {'deep': ('#4A2216', DEEP, TERRA, 70), 'cream': ('#FFF8EE', '#E8D6BF', TERRA, 55),
                                    'gold': ('#F6D7A4', '#D9A866', DEEP, 40), 'terra': ('#DB7A4E', '#9E4226', CREAM, 60)}.items():
        base = _radial(c0, c1, W / 2, H * 0.36, 1500)
        im = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
        _arches(ImageDraw.Draw(im, 'RGBA'), arc, aa)
        arr = np.asarray(im).astype(np.float32)
        bgs[name] = [Image.fromarray(np.clip(arr + _grain(i, 7), 0, 255).astype(np.uint8)) for i in range(4)]
    return bgs
BGS = None
def bg(name, t): return BGS[name][int(t * 12) % 4].copy()

# ---------------------------------------------------------------- video readers
class Reader:
    def __init__(self, clip, src, speed=1.0, w=W, h=H, scale=1.0, focus=None, ty=0.40, tx=0.5, extra='', sharpen=True):
        path = os.path.join(SRC, f'clip{clip}.mp4')
        if clip == '09' and os.path.exists(os.path.join(SRC, 'clip09s.mp4')):
            path = os.path.join(SRC, 'clip09s.mp4')                      # shot-by-shot stabilised montage
        sw, shh = int(round(w * scale / 2) * 2), int(round(h * scale / 2) * 2)
        fx, fy = focus or (0.5, 0.5)
        ox = clamp(tx * w - fx * sw, w - sw, 0); oy = clamp(ty * h - fy * shh, h - shh, 0)
        vf = [f'setpts=(PTS-STARTPTS)/{speed:.5f}']
        if clip in LOWRES: vf.append('hqdn3d=1.5:1.5:6:6')                  # calm the 320p compression crawl before upscaling
        vf += [f'fps={FPS}', f'scale={sw}:{shh}:flags=lanczos']
        if sw != w or shh != h: vf.append(f'crop={w}:{h}:{int(-ox)}:{int(-oy)}')
        if sharpen and clip in LOWRES: vf.append('unsharp=5:5:0.7:3:3:0')
        vf.append('eq=contrast=1.05:saturation=1.08:gamma=0.98,colorbalance=rs=0.02:bs=-0.03')
        if extra: vf.append(extra)
        cmd = ['ffmpeg', '-v', 'error', '-ss', f'{max(0, src):.3f}', '-i', path, '-an', '-vf', ','.join(vf),
               '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
        self.w, self.h = w, h; self.p = subprocess.Popen(cmd, stdout=subprocess.PIPE); self.last = None
    def read(self):
        b = self.p.stdout.read(self.w * self.h * 3)
        if len(b) == self.w * self.h * 3: self.last = Image.frombytes('RGB', (self.w, self.h), b)
        elif self.last is None: self.last = Image.new('RGB', (self.w, self.h))
        return self.last
    def close(self):
        try: self.p.stdout.close(); self.p.kill(); self.p.wait()
        except Exception: pass

def blur_bg(small, dim=0.42, r=5):
    im = small.filter(ImageFilter.GaussianBlur(r)).resize((W, H), Image.BILINEAR)
    a = np.asarray(im).astype(np.float32) * dim + np.array([18, 8, 4], np.float32) * (1 - dim) * 0.6
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

def darken_bottom(fr, y0=900, amt=0.75):
    a = np.asarray(fr).astype(np.float32)
    g = np.clip((np.arange(H) - y0) / (H - y0), 0, 1) ** 0.9 * amt
    a *= (1 - g)[:, None, None]
    return Image.fromarray(a.astype(np.uint8))

def darken_top(fr, y1=700, amt=0.6):
    a = np.asarray(fr).astype(np.float32)
    g = np.clip((y1 - np.arange(H)) / y1, 0, 1) ** 1.2 * amt
    a *= (1 - g)[:, None, None]
    return Image.fromarray(a.astype(np.uint8))

def dim(fr, k):
    return Image.fromarray((np.asarray(fr).astype(np.float32) * k).astype(np.uint8))

@lru_cache(maxsize=8)
def rmask(w, h, r):
    m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255); return m

# ---------------------------------------------------------------- captions (FLIP: spoken word flips to gold + pops)
CAP_F, CAP_S, CAP_MAXW, CAP_LH = 'inter', 82, 820, 100
def draw_caps(fr, t, cy=1335):
    for t0, t1, ws in CAP_CHUNKS:
        if not (t0 <= t < t1): continue
        out = prog(t, t1 - 0.10, t1)
        # layout into lines
        sp = 30; lines = [[]]; cur = 0
        for w in ws:
            ww = tw(w[0], CAP_F, CAP_S)
            if lines[-1] and cur + sp + ww > CAP_MAXW: lines.append([]); cur = 0
            cur += (sp if lines[-1] else 0) + ww; lines[-1].append((w, ww))
        active = max([i for i, w in enumerate(ws) if w[1] <= t] or [-1])
        y = cy - (len(lines) - 1) * CAP_LH / 2
        idx = 0
        for ln in lines:
            total = sum(ww for _, ww in ln) + sp * (len(ln) - 1); x = W / 2 - total / 2
            for (w, ww) in ln:
                s, wt, hl = w
                if t >= wt - 0.02:
                    u = eo3(prog(t, wt - 0.02, wt + 0.09))
                    col = GOLD if (idx == active or hl) else CREAM
                    pop = 1 + 0.05 * math.sin(math.pi * prog(t, wt, wt + 0.12)) if idx == active else 1.0
                    sc = lerp(0.82, 1.0, u) * pop
                    text(fr, s, CAP_F, CAP_S, col, x + ww / 2, y + (1 - u) * 14 - out * 10, alpha=u * (1 - out), scale=sc,
                         sh=0.75, shr=16, stroke=0)
                x += ww + sp; idx += 1
            y += CAP_LH

# ---------------------------------------------------------------- overlays on face shots
def ov_stamp(fr, t):
    t0 = po('A8') + 0.03
    if t < t0: return
    u = prog(t, t0, t0 + 0.13); s = lerp(1.4, 1.0, eo3(u)); a = clamp(u * 3)
    st = stamp_tile("WE CAN'T DO IT.", RED, 128)
    paste(fr, st, W / 2, 1270, a, s, rot=5)

@lru_cache(maxsize=8)
def stamp_tile(s, col=RED, size=124):
    t = tile(s, 'anton', size, col)
    pw, ph = t.width + 90, t.height + 30
    im = Image.new('RGBA', (pw, ph), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((6, 6, pw - 7, ph - 7), 18, outline=rgb(col), width=10)
    d.rounded_rectangle((20, 20, pw - 21, ph - 21), 10, outline=rgb(col, 150), width=3)
    im.paste(t, ((pw - t.width) // 2, (ph - t.height) // 2), t)
    # worn ink texture
    n = (np.random.default_rng(5).random((ph, pw)) > 0.12).astype(np.uint8)
    a = (np.asarray(im.getchannel('A')) * n).astype(np.uint8); im.putalpha(Image.fromarray(a))
    return im

def ov_bar(fr, t):
    if t < BAR_T: return
    d = ImageDraw.Draw(fr, 'RGBA')
    u = eo3(prog(t, BAR_T, BAR_T + 0.18))
    fill = eo3(prog(t, BAR_T + 0.08, ot('B2', 3.10)))
    done = t >= ot('B2', 3.06)
    y = 1330 + (1 - u) * 40; x0, x1 = 130, 950
    d.rounded_rectangle((x0 - 40, y - 120, x1 + 40, y + 80), 34, fill=rgb(INK, int(170 * u)))
    lab = 'RENOVATION'
    text(fr, lab, 'anton', 64, CREAM, x0 + tw(lab, 'anton', 64) / 2, y - 62, alpha=u, sh=0)
    pct = f'{int(round(fill * 100))}%'
    text(fr, pct, 'anton', 64, GOLD, x1 - tw(pct, 'anton', 64) / 2, y - 62, alpha=u, sh=0)
    d.rounded_rectangle((x0, y, x1, y + 30), 15, fill=rgb(CREAM, int(55 * u)))
    if fill > 0.02: d.rounded_rectangle((x0, y, x0 + (x1 - x0) * fill, y + 30), 15, fill=rgb(GOLD, int(255 * u)))
    if done:
        v = prog(t, ot('B2', 3.06), ot('B2', 3.06) + 0.16)
        text(fr, 'FINISHED ✓' if False else 'FINISHED', 'inter', 50, GOLD, W / 2, y + 100, alpha=v, scale=lerp(1.3, 1, eo3(v)), sh=0.6)

@lru_cache(maxsize=4)
def neon_tiles(s, size):
    core = tile(s, 'inter', size, '#FFF4E6', stroke=0)
    rim = tile(s, 'inter', size, '#FFB36B', stroke=5, scol='#FF7A45')
    pad = 60
    g = Image.new('RGBA', (rim.width + 2 * pad, rim.height + 2 * pad), (0, 0, 0, 0)); g.paste(rim, (pad, pad), rim)
    glow = g.filter(ImageFilter.GaussianBlur(22)); glow2 = g.filter(ImageFilter.GaussianBlur(8))
    return core, rim, glow, glow2

def ov_neon(fr, t):
    t0 = ot('F3', 0.80)
    if t < t0: return
    # flicker on
    k = t - t0
    on = 1.0 if k > 0.32 else (1.0 if int(k * 30) % 3 != 1 else 0.25)
    on *= eo3(prog(t, t0, t0 + 0.06))
    core, rim, glow, glow2 = neon_tiles('OPEN NOW', 150)
    cy = 420
    d = ImageDraw.Draw(fr, 'RGBA')
    d.rounded_rectangle((150, cy - 130, 930, cy + 130), 60, outline=rgb('#FF9A5C', int(200 * on)), width=6)
    paste(fr, glow, W / 2, cy, on * 0.9); paste(fr, glow2, W / 2, cy, on * 0.8)
    paste(fr, rim, W / 2, cy, on); paste(fr, core, W / 2, cy, on)

def heart(d, cx, cy, s, col):
    pts = []
    for i in range(60):
        a = i / 60 * 2 * math.pi
        x = 16 * math.sin(a) ** 3; y = 13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)
        pts.append((cx + x * s, cy - y * s))
    d.polygon(pts, fill=col)

def ov_love(fr, t):
    if t < LOVE_T: return
    u1 = eo3(prog(t, LOVE_T, LOVE_T + 0.18))
    tr = ot('G1', 3.62); u2 = prog(t, tr, tr + 0.16)
    d = ImageDraw.Draw(fr, 'RGBA')
    d.rounded_rectangle((120, 1170, 960, 1500), 40, fill=rgb(INK, int(150 * max(u1, 0))))
    text(fr, 'the love of', 'play', 78, CREAM, W / 2, 1250 + (1 - u1) * 20, alpha=u1, sh=0.4)
    if u2 > 0:
        text(fr, 'RATLAM', 'anton', 190, GOLD, W / 2 - 40, 1385, alpha=clamp(u2 * 3), scale=lerp(1.3, 1, eo3(u2)), sh=0.6)
        v = eback(prog(t, tr + 0.08, tr + 0.38))
        if v > 0: heart(d, W / 2 + 290, 1372, 3.4 * v, rgb(RED))

# ---------------------------------------------------------------- cards
def letters_rise(fr, s, fk, size, col, cy, t, t0, per=0.025, dur=0.22, cx=W / 2, sh=0.5, track=0):
    """per-letter spring up (SPRING)"""
    total = tw(s, fk, size, track); x = cx - total / 2; f = F(fk, size)
    for i, ch in enumerate(s):
        cw = f.getlength(ch)
        if ch != ' ':
            u = prog(t, t0 + i * per, t0 + i * per + dur)
            if u > 0:
                e = eback(u, 2.0)
                text(fr, ch, fk, size, col, x + cw / 2, cy + (1 - e) * size * 0.5, alpha=clamp(u * 2.5), scale=lerp(0.6, 1, min(e, 1.08)), sh=sh)
        x += cw + track

def slam(fr, s, fk, size, col, cx, cy, t, t0, dur=0.14, s0=1.3, sh=0.55, rot=0.0, stroke=0, scol=None):
    if t < t0: return
    u = prog(t, t0, t0 + dur)
    text(fr, s, fk, size, col, cx, cy, alpha=clamp(u * 3), scale=lerp(s0, 1.0, eo3(u)), rot=rot, sh=sh, stroke=stroke, scol=scol)

def words_in(fr, items, fk, size, col, cy, t, sh=0.4, sp=18):
    """items: [(word, t_word)] centered line, each word fades/rises in on its time"""
    widths = [tw(w, fk, size) for w, _ in items]; total = sum(widths) + sp * (len(items) - 1); x = W / 2 - total / 2
    for (w, tt), ww in zip(items, widths):
        u = eo3(prog(t, tt - 0.03, tt + 0.12))
        if u > 0: text(fr, w, fk, size, col, x + ww / 2, cy + (1 - u) * 16, alpha=u, sh=sh)
        x += ww + sp

CONF = [(random.Random(i).uniform(-1, 1), random.Random(i + 50).uniform(-1.2, -0.4), random.Random(i + 9).choice([GOLD, CREAM, TERRA, RED]),
         random.Random(i + 3).uniform(10, 22), random.Random(i + 4).uniform(0, 6.28)) for i in range(70)]
def confetti(fr, t, t0, cx, cy, spread=900):
    if t < t0: return
    k = t - t0; d = ImageDraw.Draw(fr, 'RGBA')
    for vx, vy, col, s, ph in CONF:
        x = cx + vx * spread * (1 - math.exp(-k * 4)); y = cy + vy * 900 * (1 - math.exp(-k * 4)) + 700 * k * k
        a = int(255 * clamp(1.4 - k))
        if a <= 0: continue
        r = s * (0.6 + 0.4 * abs(math.sin(ph + k * 9)))
        d.rectangle((x - r / 2, y - s / 2, x + r / 2, y + s / 2), fill=rgb(col, a))

def card(fr, name, t, t0, t1):
    k = t - t0
    if name == 'event':
        text(fr, 'A VERY BIG', 'anton', 150, CREAM, W / 2, 700, alpha=eo3(prog(k, 0, 0.12)), scale=lerp(1.25, 1, eo3(prog(k, 0, 0.16))))
        slam(fr, 'EVENT', 'anton', 330, GOLD, W / 2, 935, t, ot('A3', 9.80))
        tr = ot('A3', 10.08)
        words_in(fr, [('just', tr), ('like', ot('A3', 10.36)), ('the', ot('A3', 10.6)), ('current', ot('A3', 10.72))], 'play', 70, CREAM, 1160, t)
        words_in(fr, [('trend', ot('A3', 10.96)), ('in', ot('A3', 11.26)), ('Ratlam.', ot('A3', 11.4))], 'play', 70, CREAM, 1255, t)
        rr = ot('A3', 11.4)
        if t > rr:
            d = ImageDraw.Draw(fr, 'RGBA'); u = eo3(prog(t, rr, rr + 0.3))
            d.rectangle((W / 2 - 300 * u, 1320, W / 2 + 300 * u, 1326), fill=rgb(GOLD))
    elif name == 'carpet':
        d = ImageDraw.Draw(fr, 'RGBA')
        u = eo3(prog(k, 0, 0.32)); top = lerp(H + 10, 620, u)
        bw, tw_ = 1000, 300
        wt = lerp(bw, tw_, (H - top) / (H - 620)) if top < H else bw
        d.polygon([(W / 2 - bw / 2, H), (W / 2 + bw / 2, H), (W / 2 + wt / 2, top), (W / 2 - wt / 2, top)], fill=rgb('#A3171F'))
        d.polygon([(W / 2 - bw / 2 + 40, H), (W / 2 - bw / 2 + 60, H), (W / 2 - wt / 2 + 14, top), (W / 2 - wt / 2 + 10, top)], fill=rgb(GOLD, 200))
        d.polygon([(W / 2 + bw / 2 - 60, H), (W / 2 + bw / 2 - 40, H), (W / 2 + wt / 2 - 10, top), (W / 2 + wt / 2 - 14, top)], fill=rgb(GOLD, 200))
        # stanchions
        for side in (-1, 1):
            for j, (yy, sc) in enumerate([(1500, 1.0), (1050, 0.62), (820, 0.42)]):
                v = eo3(prog(k, 0.12 + j * 0.05, 0.3 + j * 0.05))
                if v <= 0: continue
                x = W / 2 + side * (lerp(bw, tw_, (H - yy) / (H - 620)) / 2 + 60 * sc)
                d.rectangle((x - 7 * sc, yy - 210 * sc * v, x + 7 * sc, yy), fill=rgb(GOLD))
                d.ellipse((x - 18 * sc, yy - 210 * sc * v - 18 * sc, x + 18 * sc, yy - 210 * sc * v + 18 * sc), fill=rgb(GOLD))
        slam(fr, 'RED CARPET', 'anton', 170, CREAM, W / 2, 480, t, t0 + 0.06, s0=1.15)
    elif name == 'invites':
        text(fr, 'BIG INVITES', 'anton', 175, DEEP, W / 2, 430, alpha=eo3(prog(k, 0, 0.1)), scale=lerp(1.15, 1, eo3(prog(k, 0, 0.14))), sh=0.15)
        for i, (rot, dx) in enumerate([(12, -190), (-10, 190), (0, 0)]):
            u = prog(k, 0.05 + i * 0.07, 0.30 + i * 0.07)
            if u <= 0: continue
            e = eback(u, 1.4)
            paste(fr, invite_tile(), W / 2 + dx * e, lerp(1900, 1110, e), alpha=clamp(u * 3), rot=rot * e)
    elif name == 'show':
        d = ImageDraw.Draw(fr, 'RGBA')
        for side in (-1, 1):
            ang = math.radians(side * lerp(35, 12, eo3(prog(k, 0, 0.5))))
            ox, oy = W / 2 + side * 560, -60; L = 2300
            cx_, cy_ = ox + math.sin(-ang) * L * -1 * -1, oy + math.cos(ang) * L
            px, py = math.cos(ang) * 260, math.sin(ang) * 260
            ex = W / 2 - side * 60 + side * math.sin(ang) * 400
            d.polygon([(ox, oy), (ex - 330, 1500), (ex + 330, 1500)], fill=rgb('#FFE7C2', 38))
            d.ellipse((ex - 330, 1440, ex + 330, 1560), fill=rgb('#FFE7C2', 30))
        text(fr, 'THE WHOLE', 'anton', 130, CREAM, W / 2, 760, alpha=eo3(prog(k, 0, 0.1)), scale=lerp(1.3, 1, eo3(prog(k, 0, 0.14))))
        slam(fr, 'SHOW.', 'play', 225, GOLD, W / 2, 960, t, t0 + 0.14)
        sparkle(fr, t, t0 + 0.2)
    elif name == 'why':
        u = prog(k, 0, 0.12)
        text(fr, 'WHY?', 'play', 255, DEEP, W / 2, 900, alpha=clamp(u * 3), scale=lerp(1.2, 1, eo3(u)) + 0.03 * k, rot=-4, sh=0.2)
    elif name == 'calendar':
        slam(fr, 'BACK-TO-BACK', 'anton', 150, DEEP, W / 2, 360, t, t0, s0=1.2, sh=0.12)
        slam(fr, 'BOOKINGS', 'anton', 150, TERRA, W / 2, 520, t, po('B4') + 0.01, s0=1.2, sh=0.12)
        d = ImageDraw.Draw(fr, 'RGBA')
        gx0, gy0, cw, ch, gap = 105, 690, 112, 96, 14
        days = 'MTWTFSS'
        for c in range(7):
            text(fr, days[c], 'inter', 34, DEEP, gx0 + c * (cw + gap) + cw / 2, gy0 - 40, alpha=eo3(prog(k, 0.05, 0.25)), sh=0)
        order = list(range(35)); random.Random(7).shuffle(order)
        tf0, tf1 = t0 + 0.25, ot('B4', 7.95)
        for n in range(35):
            r, c = divmod(n, 7)
            x, y = gx0 + c * (cw + gap), gy0 + r * (ch + gap)
            v = eo3(prog(k, 0.02 + n * 0.006, 0.2 + n * 0.006))
            d.rounded_rectangle((x, y, x + cw, y + ch), 16, fill=rgb('#FFFFFF', int(150 * v)), outline=rgb(DEEP, int(40 * v)), width=2)
            tn = tf0 + order.index(n) / 35 * (tf1 - tf0)
            if t >= tn:
                u = eo3(prog(t, tn, tn + 0.10)); s = lerp(0.4, 1, u)
                mx, my = x + cw / 2, y + ch / 2
                d.rounded_rectangle((mx - cw / 2 * s, my - ch / 2 * s, mx + cw / 2 * s, my + ch / 2 * s), 16, fill=rgb(TERRA if n % 3 else DEEP, int(255 * u)))
                text(fr, 'BOOKED', 'inter', 22, CREAM, mx, my, alpha=u, sh=0)
        for lab, tt, x in [('ROOMS', ot('B4', 7.16), W / 2 - 190), ('EVENTS', ot('B4', 7.72), W / 2 + 190)]:
            if t < tt: continue
            u = eback(prog(t, tt, tt + 0.22)); pw = tw(lab, 'anton', 80) + 80
            d.rounded_rectangle((x - pw / 2 * u, 1390 - 60 * u, x + pw / 2 * u, 1390 + 60 * u), 60 * u, fill=rgb(DEEP))
            text(fr, lab, 'anton', 80, GOLD, x, 1390, alpha=clamp(u), scale=max(0.01, u), sh=0)
    elif name == 'party':
        text(fr, 'our', 'play', 110, GOLD, W / 2, 640, alpha=eo3(prog(k, 0, 0.12)), sh=0.4)
        letters_rise(fr, 'RELAUNCH', 'anton', 200, CREAM, 820, t, ot('C1', 10.80), per=0.02)
        slam(fr, 'PARTY', 'anton', 260, TERRA, W / 2, 1065, t, ot('C1', 11.68), s0=1.2)
        confetti(fr, t, ot('C1', 11.70), W / 2, 1040)
        # date picker: tries to book a date
        u = eo3(prog(k, 0.2, 0.4))
        if u > 0:
            d = ImageDraw.Draw(fr, 'RGBA')
            d.rounded_rectangle((250, 1240, 830, 1370), 30, outline=rgb(CREAM, int(200 * u)), width=4)
            cur = '_' if int(t * 4) % 2 else ' '
            text(fr, f'DATE:  ?? / ??{cur}', 'mono', 58, CREAM, W / 2, 1303, alpha=u, sh=0)
    elif name == 'booked':
        words_in(fr, [('YOU', po('C2') + 0.06), ('GUYS', ot('C2', 12.78))], 'inter', 80, CREAM, 560, t)
        slam(fr, 'BOOKED', 'anton', 270, CREAM, W / 2, 820, t, ot('C2', 12.97))
        slam(fr, 'US OUT!', 'anton', 270, DEEP, W / 2, 1100, t, ot('C2', 13.22))
        if t > ot('C2', 13.22):
            st = stamp_tile('SOLD OUT', CREAM, 90)
            u = prog(t, ot('C2', 13.30), ot('C2', 13.42))
            paste(fr, st, W / 2 + 180, 1380, clamp(u * 3), lerp(1.4, 1, eo3(u)), rot=-10)
    elif name == 'guests':
        words_in(fr, [('because', ot('D3', 3.84)), ('serving', ot('D3', 4.06))], 'play', 80, CREAM, 470, t)
        letters_rise(fr, 'OUR GUESTS', 'anton', 190, CREAM, 665, t, ot('D3', 4.46), per=0.022)
        ta = ot('D3', 5.24)
        slam(fr, 'always.', 'play', 220, GOLD, W / 2, 875, t, ta, s0=1.2)
        if t > ta + 0.1:
            d = ImageDraw.Draw(fr, 'RGBA'); u = eo3(prog(t, ta + 0.1, ta + 0.4))
            d.line([(W / 2 - 330, 990), (W / 2 - 330 + 660 * u, 983)], fill=rgb(GOLD), width=8)
        words_in(fr, [('come', ot('D3', 5.62)), ('before', ot('D3', 5.90))], 'play', 80, CREAM, 1105, t)
        # D4 (no HQ footage for this line): the party for ourselves comes second, struck through
        words_in(fr, [('THROWING', ot('D4', 6.86)), ('A', ot('D4', 7.0)), ('PARTY', ot('D4', 7.18))], 'anton', 104, '#E6D8C6', 1240, t)
        words_in(fr, [('FOR', ot('D4', 7.46)), ('OURSELVES', ot('D4', 7.70))], 'anton', 104, '#E6D8C6', 1360, t)
        ts_ = ot('D4', 8.05)
        if t > ts_:
            d = ImageDraw.Draw(fr, 'RGBA'); u = eo3(prog(t, ts_, ts_ + 0.18))
            for yy, hw in [(1240, 280), (1360, 270)]:
                d.line([(W / 2 - hw, yy + 6), (W / 2 - hw + 2 * hw * u, yy - 4)], fill=rgb(RED), width=12)
    elif name == 'live':
        text(fr, 'JALSARA', 'cinzel', 120, CREAM, W / 2, 560, alpha=eo3(prog(k, 0, 0.2)), track=lerp(60, 14, eo5(prog(k, 0, 0.6))), sh=0.4)
        slam(fr, 'Project B', 'play', 170, GOLD, W / 2, 760, t, ot('E1', 14.80), s0=1.2)
        tl = ot('E1', 15.36)
        slam(fr, 'IS LIVE', 'anton', 280, CREAM, W / 2 + 60, 1010, t, tl)
        if t > tl:
            d = ImageDraw.Draw(fr, 'RGBA')
            cx_, cy_ = W / 2 - 330, 1000
            pulse = 0.5 + 0.5 * math.sin((t - tl) * 9)
            for j in range(3):
                ph = ((t - tl) * 1.4 + j / 3) % 1
                r = 40 + 120 * ph
                d.ellipse((cx_ - r, cy_ - r, cx_ + r, cy_ + r), outline=rgb(RED, int(200 * (1 - ph))), width=5)
            r = 38 + 6 * pulse
            d.ellipse((cx_ - r, cy_ - r, cx_ + r, cy_ + r), fill=rgb(RED))
        u = eo3(prog(t, tl + 0.25, tl + 0.5))
        if u > 0:
            d = ImageDraw.Draw(fr, 'RGBA'); pw = 420
            d.rounded_rectangle((W / 2 - pw / 2, 1210, W / 2 + pw / 2, 1300), 45, fill=rgb(GOLD, int(255 * u)))
            text(fr, 'JALSARA 2.0', 'inter', 50, DEEP, W / 2, 1255, alpha=u, sh=0)
    elif name == 'checklist':
        text(fr, 'JALSARA 2.0', 'cinzel', 84, GOLD, W / 2, 420, alpha=eo3(prog(k, 0, 0.2)), track=lerp(40, 10, eo5(prog(k, 0, 0.6))), sh=0.7, shr=18)
        text(fr, "what's new", 'play', 76, CREAM, W / 2, 545, alpha=eo3(prog(k, 0.1, 0.3)), sh=0.7)
        d = ImageDraw.Draw(fr, 'RGBA')
        for i, (lab, tt, _) in enumerate(LIST):
            if t < tt - 0.02: continue
            u = eo3(prog(t, tt - 0.02, tt + 0.16)); y = 830 + i * 165
            cur = (i == len(LIST) - 1) or t < LIST[i + 1][1]
            size = fit(lab, 'anton', 96, 760)
            x0 = 120 + (1 - u) * -60
            d.rounded_rectangle((x0 - 30, y - 70, 990, y + 70), 36, fill=rgb(INK, int((190 if cur else 140) * u)),
                                outline=rgb(GOLD, int(255 * u)) if cur else None, width=4)
            v = eback(prog(t, tt + 0.05, tt + 0.28))
            if v > 0:
                r = 38 * v; cx_ = x0 + 30
                d.ellipse((cx_ - r, y - r, cx_ + r, y + r), fill=rgb(GOLD))
                if v > 0.6:
                    w_ = prog(t, tt + 0.15, tt + 0.30)
                    pts = [(cx_ - 17, y + 1), (cx_ - 5, y + 14), (cx_ + 18, y - 14)]
                    d.line(pts[:2] if w_ < 0.5 else pts, fill=rgb(DEEP), width=8, joint='curve')
            text(fr, lab, 'anton', size, CREAM if cur else '#E6D8C6', x0 + 95 + tw(lab, 'anton', size) / 2, y - 4, alpha=u, sh=0.3)
    elif name == 'end':
        words_in(fr, [('the', t0 + 0.0), ('new', ot('G2', 5.86))], 'play', 110, GOLD, 640, t)
        text(fr, 'JALSARA', 'cinzel', 150, CREAM, W / 2, 840, alpha=eo3(prog(t, ot('G2', 5.98), ot('G2', 6.2))),
             track=lerp(28, 8, eo5(prog(t, ot('G2', 5.98), ot('G2', 6.8)))), sh=0.5)
        d = ImageDraw.Draw(fr, 'RGBA'); u = eo3(prog(t, ot('G2', 6.2), ot('G2', 6.6)))
        d.rectangle((W / 2 - 330 * u, 975, W / 2 + 330 * u, 979), fill=rgb(GOLD))
        text(fr, 'HOTEL  &  RESTO   ·   RATLAM', 'interm', 40, CREAM, W / 2, 1040, alpha=u, sh=0, track=4)
        tt = ot('G2', 6.40)
        if t > tt:
            v = eback(prog(t, tt, tt + 0.3)); pw = 560
            d.rounded_rectangle((W / 2 - pw / 2 * v, 1180 - 70 * v, W / 2 + pw / 2 * v, 1180 + 70 * v), 70 * v, fill=rgb(GOLD))
            text(fr, 'OPEN TODAY', 'anton', 92, DEEP, W / 2, 1176, alpha=clamp(v), scale=max(0.01, v), sh=0)
        sparkle(fr, t, ot('G2', 6.45))
        fo = prog(t, END - 0.35, END)
        if fo > 0: fr.paste(Image.blend(fr, Image.new('RGB', (W, H), DEEP), fo))

SPK = [(random.Random(i).uniform(80, 1000), random.Random(i + 1).uniform(300, 1500), random.Random(i + 2).uniform(0, 1)) for i in range(26)]
def sparkle(fr, t, t0):
    if t < t0: return
    d = ImageDraw.Draw(fr, 'RGBA')
    for x, y, ph in SPK:
        a = math.sin(math.pi * ((t - t0) * 1.6 + ph) % math.pi)
        if a <= 0.05: continue
        s = 14 * a
        d.polygon([(x, y - s * 2), (x + s * 0.4, y - s * 0.4), (x + s * 2, y), (x + s * 0.4, y + s * 0.4), (x, y + s * 2),
                   (x - s * 0.4, y + s * 0.4), (x - s * 2, y), (x - s * 0.4, y - s * 0.4)], fill=rgb('#FFF1D6', int(230 * a)))

@lru_cache(maxsize=1)
def invite_tile():
    w, h = 470, 640
    im = Image.new('RGBA', (w + 40, h + 40), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    sh = Image.new('L', im.size, 0); ImageDraw.Draw(sh).rounded_rectangle((26, 30, w + 26, h + 30), 26, fill=150)
    sh = sh.filter(ImageFilter.GaussianBlur(10)); im.paste(Image.new('RGBA', im.size, (0, 0, 0, 255)), (0, 0), sh)
    d.rounded_rectangle((20, 20, w + 20, h + 20), 26, fill=rgb(DEEP))
    d.rounded_rectangle((44, 44, w - 4, h - 4), 16, outline=rgb(GOLD), width=4)
    for s_, fk, sz, col, y in [("you're", 'play', 70, GOLD, 210), ('invited', 'play', 86, GOLD, 300),
                               ('JALSARA', 'cinzel', 56, CREAM, 450), ('GRAND RELAUNCH', 'interm', 26, CREAM, 520)]:
        tt = tile(s_, fk, sz, col, track=4 if fk == 'interm' else 0); im.paste(tt, (20 + (w - tt.width) // 2, y - tt.height // 2), tt)
    return im

# ---------------------------------------------------------------- flashback (rewind montage of old Project B reels)
WIN = (230, 560, 620, 1102)
def flash(fr, t, win):
    x, y, w, h = WIN
    fr.paste(win, (x, y), rmask(w, h, 36))
    d = ImageDraw.Draw(fr, 'RGBA')
    for yy in range(y, y + h, 4): d.line((x, yy, x + w, yy), fill=(0, 0, 0, 26))
    d.rounded_rectangle((x - 3, y - 3, x + w + 3, y + h + 3), 38, outline=rgb(GOLD, 180), width=3)
    # REW badge + reverse timecode
    if int(t * 3) % 2 == 0:
        d.polygon([(x + 40, y + 50), (x + 64, y + 36), (x + 64, y + 64)], fill=rgb(CREAM)); d.polygon([(x + 64, y + 50), (x + 88, y + 36), (x + 88, y + 64)], fill=rgb(CREAM))
    text(fr, 'REWIND', 'mono', 34, CREAM, x + 160, y + 50, sh=0.6)
    days = max(0, 90 - int(t * 30))
    text(fr, f'-{days:02d} DAYS', 'mono', 34, CREAM, x + w - 110, y + h - 50, sh=0.6)
    a = po('A1')
    words_in(fr, [('FOR', ot('A1', 3.28)), ('THE', ot('A1', 3.64)), ('PAST', ot('A1', 3.76)), ('FEW', ot('A1', 4.06)), ('MONTHS', ot('A1', 4.28))],
             'inter', 54, CREAM, 300, t, sh=0.5)
    letters_rise(fr, "WE'VE BEEN HYPING UP", 'anton', 94, GOLD, 425, t, ot('A1', 4.46), per=0.016, dur=0.2)
    slam(fr, 'Project B', 'play', 170, CREAM, W / 2, 640, t, ot('A1', 5.74), s0=1.3, sh=0.9, rot=-4)

# ---------------------------------------------------------------- frame loop
def shot_at(t):
    for s in SHOTS:
        if s[0] <= t < s[1]: return s
    return SHOTS[-1]

class Renderer:
    def __init__(self):
        self.key = None; self.rd = None; self.sub = None; self.subkey = None
    def reader(self, key, mk):
        if key != self.key:
            if self.rd: self.rd.close()
            self.rd = mk(); self.key = key
        return self.rd.read()
    def subreader(self, key, mk):
        if key != self.subkey:
            if self.sub: self.sub.close()
            self.sub = mk(); self.subkey = key
        return self.sub.read()

    def frame(self, t):
        t0, t1, kind, o = shot_at(t)
        off = t - t0
        if kind == 'face':
            c = o['clip']
            fr = self.reader(('f', t0), lambda: Reader(c, o['src'] + off, 1.0, scale=o['scale'], focus=FOCUS[c], ty=o.get('ty', 0.40))).copy()
            fr = darken_bottom(fr, 1050, 0.55)
            if o.get('stamp'): ov_stamp(fr, t)
            if o.get('bar'): ov_bar(fr, t)
            if o.get('neon'): ov_neon(fr, t)
            if o.get('love'): ov_love(fr, t)
            draw_caps(fr, t, cy=1335)
            return fr
        if kind == 'flash':
            fr = bg('deep', t)
            win = self.reader(('w', t0), lambda: Reader('09', o['src'] + off * o['speed'], o['speed'], w=WIN[2], h=WIN[3],
                              extra='eq=saturation=0.55:contrast=1.08,colorbalance=rs=0.08:gs=0.03:bs=-0.06', sharpen=False))
            flash(fr, t, win)
            return fr
        # cards
        b = o['bg']
        if isinstance(b, tuple):
            _, c, src = b
            small = self.reader(('b', t0), lambda: Reader(c, src + off, 1.0, w=270, h=480, sharpen=False))
            fr = blur_bg(small, 0.40, 4)
        elif b == 'list':
            i = max([j for j, it in enumerate(LIST) if it[1] - 0.02 <= t] or [0])
            c, src = LIST[i][2]; st = LIST[i][1] - 0.02 if i else t0
            sm = self.reader(('L', i), lambda: Reader(c, src + (t - st), 1.0, w=540, h=960, sharpen=False))
            fr = sm.resize((W, H), Image.BICUBIC)
            fr = dim(fr, 0.62); fr = darken_bottom(fr, 600, 0.6); fr = darken_top(fr)
        else:
            fr = bg(b, t)
        card(fr, o['name'], t, t0, t1)
        return fr

def main():
    global SRC, BGS
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True); ap.add_argument('--out', default='out.mp4')
    ap.add_argument('--start', type=float, default=0.0); ap.add_argument('--end', type=float, default=None)
    ap.add_argument('--stills', default=''); ap.add_argument('--info', action='store_true')
    a = ap.parse_args(); SRC = a.src
    if a.info:
        for k in P: print(k, f'{P[k][3]:.3f}')
        for s in SHOTS: print(f'{s[0]:7.3f} {s[1]:7.3f} {s[2]:6s} {s[3].get("name", s[3].get("clip"))}')
        print('END', END); return
    BGS = make_bgs()
    if a.stills:
        for tt in a.stills.split(','):
            R_ = Renderer(); R_.frame(float(tt)).save(os.path.join(os.path.dirname(a.out) or '.', f'still_{float(tt):06.2f}.png'))
        return
    end = a.end if a.end is not None else END
    n0, n1 = int(round(a.start * FPS)), int(round(end * FPS))
    enc = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                            '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', a.out], stdin=subprocess.PIPE)
    R_ = Renderer()
    for n in range(n0, n1):
        enc.stdin.write(R_.frame(n / FPS).tobytes())
    enc.stdin.close(); enc.wait()

if __name__ == '__main__':
    main()
