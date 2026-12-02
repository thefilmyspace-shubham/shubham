"""Central Bajaj - Pulsar N160 SS feature reel, paper cut-out / scrapbook style (ref: @sethi_hero IG DfB1Zl_s54t).
Design space 1080x1920; --scale 2 renders 2160x3840. Frames are piped to ffmpeg.
  python3 render.py --scale 0.5 --fps 10 --out preview.mp4
  python3 render.py --scale 2 --fps 60 --start 0 --end 14 --out p0.mp4   (chunks, then concat)
  python3 render.py --stills 1.2,7.5,12 --scale 0.5   -> still_*.png
"""
import os, sys, math, json, random, argparse, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(HERE, 'assets')
W, H = 1080, 1920
END = 53.0

# ---------- palette (from the reference) ----------
CREAM = (238, 229, 208); KRAFT = (178, 134, 86); BLUE = (44, 92, 196); GREEN = (40, 150, 92)
YELLOW = (242, 184, 28); RED = (212, 38, 44); NAVY = (28, 38, 66); CHAR = (46, 44, 48); WHITE = (248, 244, 234)
INK = (34, 30, 28); MUSTARD = (232, 176, 40); PAPER = (247, 242, 230); LIGHTBLUE = (90, 140, 230)

# ---------- scale-aware helpers ----------
SC = 1.0
def s(v): return int(round(v * SC))
_fonts = {}
def font(name, size):
    key = (name, s(size))
    if key not in _fonts:
        path = {'osw': 'Oswald-Bold.ttf', 'oswm': 'Oswald-Medium.ttf', 'bebas': 'BebasNeue.ttf', 'cav': 'Caveat-Bold.ttf',
                'kal': 'Kalam-Bold.ttf', 'anton': 'Anton.ttf', 'inter': 'Inter-ExtraBold.ttf', 'inters': 'Inter-SemiBold.ttf',
                'lora': 'Lora-Bold.ttf', 'lorai': 'Lora-BoldItalic.ttf'}[name]
        _fonts[key] = ImageFont.truetype(os.path.join(A, 'fonts', path), max(1, s(size)))
    return _fonts[key]

def ease_out(t): return 1 - (1 - t) ** 3
def ease_in(t): return t ** 3
def ease_io(t): return 3 * t * t - 2 * t * t * t
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def pop(lt, dur=0.32):
    """overshoot pop: returns scale factor for local time lt"""
    if lt <= 0: return 0.0
    if lt >= dur: return 1.0
    u = lt / dur
    return 1 + 0.18 * math.sin(u * math.pi) * (1 - u) ** 0.5 if u > 0.55 else ease_out(u / 0.55) * 1.08
def swing(lt, amp=9.0, freq=1.3, damp=0.9):
    if lt < 0: return 0.0
    return amp * math.exp(-damp * lt) * math.cos(2 * math.pi * freq * lt)
def drop(lt, dur=0.45, dist=600):
    """falls in from above with a small bounce: returns y offset (negative = above)"""
    if lt <= 0: return -dist
    if lt >= dur: return 0
    u = lt / dur
    if u < 0.7: return -dist * (1 - ease_in(u / 0.7) * 1.0) * 1.0 + 0
    v = (u - 0.7) / 0.3
    return -dist * 0.0 + (-28 * math.sin(v * math.pi))

def blit(canvas, im, x, y):
    """alpha-composite im onto canvas with its top-left at (x,y), with cropping"""
    x, y = int(x), int(y)
    cw, ch = canvas.size; iw, ih = im.size
    x0, y0 = max(0, x), max(0, y); x1, y1 = min(cw, x + iw), min(ch, y + ih)
    if x1 <= x0 or y1 <= y0: return
    part = im.crop((x0 - x, y0 - y, x1 - x, y1 - y))
    canvas.alpha_composite(part, (x0, y0))

def blit_c(canvas, im, cx, cy, scale=1.0, rot=0.0):
    """centered, optionally scaled/rotated"""
    if scale <= 0.01: return
    if abs(scale - 1) > 0.002:
        im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.BILINEAR)
    if abs(rot) > 0.05:
        im = im.rotate(rot, resample=Image.BICUBIC, expand=True)
    blit(canvas, im, cx - im.width / 2, cy - im.height / 2)

def shadow(im, off=(6, 9), blur=8, alpha=0.38):
    """returns im with a soft drop shadow under it (bigger canvas)"""
    pad = s(blur * 3 + max(abs(off[0]), abs(off[1])))
    out = Image.new('RGBA', (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
    sh = Image.new('RGBA', out.size, (0, 0, 0, 0))
    a = im.split()[3].point(lambda v: int(v * alpha))
    sh.paste((20, 12, 6, 255), (pad + s(off[0]), pad + s(off[1])), a)
    sh = sh.filter(ImageFilter.GaussianBlur(s(blur)))
    out.alpha_composite(sh); out.alpha_composite(im, (pad, pad))
    return out

# ---------- paper backgrounds ----------
_paper = None
def paper_tex():
    global _paper
    if _paper is None:
        p = Image.open(os.path.join(A, 'paper.jpg')).convert('L')
        p = p.resize((s(W) + s(80), s(H) + s(80)), Image.LANCZOS)
        _paper = np.asarray(p).astype(np.float32) / 255.0
    return _paper
_bgs = {}
def paper_bg(color, strength=0.55):
    key = (color, strength)
    if key in _bgs: return _bgs[key]
    t = paper_tex()
    t = (t - t.mean()) * strength * 1.6 + 1.0
    c = np.array(color, np.float32)[None, None, :]
    rgb = np.clip(c * t[..., None], 0, 255)
    # vignette
    hh, ww = t.shape
    yy, xx = np.mgrid[0:hh, 0:ww]
    r = np.sqrt(((xx - ww / 2) / ww) ** 2 + ((yy - hh / 2) / hh) ** 2)
    rgb *= (1 - 0.22 * np.clip((r - 0.25) / 0.45, 0, 1))[..., None]
    im = Image.fromarray(rgb.astype(np.uint8)).convert('RGBA')
    _bgs[key] = im
    return im
def bg_frame(color, lt, dur, strength=0.55, drift=(30, 20)):
    im = paper_bg(color, strength)
    u = clamp(lt / max(dur, 0.01))
    ox = s(40) + int(s(drift[0]) * (u - 0.5)); oy = s(40) + int(s(drift[1]) * (u - 0.5))
    return im.crop((ox, oy, ox + s(W), oy + s(H)))

# ---------- paper label (torn edges) ----------
_labels = {}
def torn_poly(w, h, jag, seed, step=14):
    rnd = random.Random(seed)
    pts = []
    x = 0
    while x < w:
        pts.append((x, rnd.uniform(0, jag))); x += rnd.uniform(step * 0.6, step * 1.4)
    pts.append((w, rnd.uniform(0, jag)))
    y = 0
    while y < h:
        pts.append((w - rnd.uniform(0, jag), y)); y += rnd.uniform(step * 0.6, step * 1.4)
    pts.append((w - rnd.uniform(0, jag), h))
    x = w
    while x > 0:
        pts.append((x, h - rnd.uniform(0, jag))); x -= rnd.uniform(step * 0.6, step * 1.4)
    pts.append((0, h - rnd.uniform(0, jag)))
    y = h
    while y > 0:
        pts.append((rnd.uniform(0, jag), y)); y -= rnd.uniform(step * 0.6, step * 1.4)
    return pts

def label(text, fill, color, fnt='osw', size=56, pad=(26, 10), jag=5, seed=1, tape=None, sh=True, tracking=0):
    """torn paper label with text. tape: None | 'top' | 'corners'"""
    key = (text, fill, color, fnt, size, pad, jag, seed, tape, sh, tracking, SC)
    if key in _labels: return _labels[key]
    f = font(fnt, size)
    bb = f.getbbox(text)
    tw, th = bb[2] - bb[0] + s(tracking) * max(0, len(text) - 1), bb[3] - bb[1]
    w, h = tw + 2 * s(pad[0]), th + 2 * s(pad[1])
    im = Image.new('RGBA', (w + s(8), h + s(8)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    poly = [(x + s(4), y + s(4)) for x, y in torn_poly(w, h, s(jag), seed, s(14))]
    d.polygon(poly, fill=fill)
    # faint inner paper edge
    if tracking:
        x = s(4) + s(pad[0]) - bb[0]
        for ch in text:
            d.text((x, s(4) + s(pad[1]) - bb[1]), ch, font=f, fill=color)
            x += f.getlength(ch) + s(tracking)
    else:
        d.text((s(4) + s(pad[0]) - bb[0], s(4) + s(pad[1]) - bb[1]), text, font=f, fill=color)
    if tape == 'top':
        im = add_tape(im, [(im.width / 2, s(6))], angle=-6)
    elif tape == 'corners':
        im = add_tape(im, [(s(14), s(10)), (im.width - s(14), s(10))], angle=45)
    out = shadow(im) if sh else im
    _labels[key] = out
    return out

def add_tape(im, points, angle=0, length=110, width=34):
    pad = s(60)
    out = Image.new('RGBA', (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
    out.alpha_composite(im, (pad, pad))
    for i, (px, py) in enumerate(points):
        t = Image.new('RGBA', (s(length), s(width)), (0, 0, 0, 0))
        td = ImageDraw.Draw(t)
        td.polygon(torn_poly(s(length), s(width), s(3), 7 + i, s(10)), fill=(236, 220, 170, 165))
        rnd = random.Random(31 + i)
        for _ in range(60):
            td.point((rnd.uniform(0, s(length)), rnd.uniform(0, s(width))), fill=(255, 255, 255, 60))
        ang = angle * (1 if i % 2 == 0 else -1)
        t = t.rotate(ang, resample=Image.BICUBIC, expand=True)
        blit(out, t, pad + px - t.width / 2, pad + py - t.height / 2)
    return out

def script_text(text, color=WHITE, size=54, fnt='cav'):
    key = ('script', text, color, size, fnt, SC)
    if key in _labels: return _labels[key]
    f = font(fnt, size); bb = f.getbbox(text)
    im = Image.new('RGBA', (bb[2] - bb[0] + s(12), bb[3] - bb[1] + s(12)), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((s(6) - bb[0], s(6) - bb[1]), text, font=f, fill=color)
    out = shadow(im, off=(2, 3), blur=3, alpha=0.3)
    _labels[key] = out
    return out

# ---------- stickers (die-cut white outline) ----------
_imgs = {}
def load(path, width):
    key = (path, s(width))
    if key not in _imgs:
        im = Image.open(os.path.join(A, path)).convert('RGBA')
        r = s(width) / im.width
        _imgs[key] = im.resize((s(width), max(1, int(im.height * r))), Image.LANCZOS)
    return _imgs[key]

def sticker(path, width, outline=10, sh=True):
    key = ('st', path, s(width), outline, sh)
    if key in _imgs: return _imgs[key]
    im = load(path, width)
    o = s(outline)
    pad = o + s(4)
    base = Image.new('RGBA', (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
    a = im.split()[3]
    big = Image.new('L', base.size, 0); big.paste(a, (pad, pad))
    big = big.filter(ImageFilter.MaxFilter(2 * (o // 2) + 1)).filter(ImageFilter.MaxFilter(2 * (o - o // 2) + 1 if o - o // 2 > 0 else 1))
    big = big.point(lambda v: 255 if v > 90 else 0)
    base.paste((250, 248, 240, 255), (0, 0), big)
    base.alpha_composite(im, (pad, pad))
    out = shadow(base, off=(8, 12), blur=10, alpha=0.4) if sh else base
    _imgs[key] = out
    return out

def polaroid(path, width, crop=None, caption=None, sh=True):
    key = ('pol', path, s(width), crop, caption)
    if key in _imgs: return _imgs[key]
    im = Image.open(os.path.join(A, path)).convert('RGB')
    if crop:
        cw, ch = im.size
        im = im.crop((int(crop[0] * cw), int(crop[1] * ch), int(crop[2] * cw), int(crop[3] * ch)))
    bw = s(width); inner = bw - 2 * s(22)
    ph = int(inner * im.height / im.width)
    im = im.resize((inner, ph), Image.LANCZOS)
    bh = ph + s(22) + (s(70) if caption else s(28))
    card = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.polygon(torn_poly(bw, bh, s(3), 5, s(16)), fill=(250, 247, 238, 255))
    card.paste(im, (s(22), s(22)))
    if caption:
        f = font('cav', 40); tb = f.getbbox(caption)
        d.text(((bw - (tb[2] - tb[0])) / 2 - tb[0], ph + s(30)), caption, font=f, fill=INK)
    out = shadow(card, off=(8, 12), blur=10, alpha=0.42) if sh else card
    _imgs[key] = out
    return out

def icon_card(title, icon, width=390, height=400, title_color=INK, head=None, head_fill=RED):
    """paper card with a header strip, big icon and a caption (like the ref's BATTERY / RANGE cards)"""
    key = ('card', title, icon, width, height, title_color, head, head_fill, SC)
    if key in _imgs: return _imgs[key]
    w, h = s(width), s(height)
    card = Image.new('RGBA', (w + s(8), h + s(8)), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.polygon([(x + s(4), y + s(4)) for x, y in torn_poly(w, h, s(4), 11, s(16))], fill=(250, 247, 238, 255))
    if head:
        f = font('osw', 30); tb = f.getbbox(head)
        hw = tb[2] - tb[0] + s(30); hh = tb[3] - tb[1] + s(14)
        strip = Image.new('RGBA', (hw, hh), (0, 0, 0, 0))
        sd = ImageDraw.Draw(strip); sd.polygon(torn_poly(hw, hh, s(3), 3, s(12)), fill=head_fill)
        sd.text((s(15) - tb[0], s(7) - tb[1]), head, font=f, fill=WHITE)
        strip = strip.rotate(-3, resample=Image.BICUBIC, expand=True)
        blit(card, strip, (card.width - strip.width) / 2, s(2))
    ic = load(icon, width * 0.46)
    blit(card, ic, (card.width - ic.width) / 2, s(height * 0.24))
    f = font('osw', 44); tb = f.getbbox(title)
    d.text(((card.width - (tb[2] - tb[0])) / 2 - tb[0], s(height * 0.24) + ic.height + s(18) - tb[1]), title, font=f, fill=title_color)
    out = shadow(card, off=(6, 10), blur=9, alpha=0.4)
    _imgs[key] = out
    return out

def hang_tag(big, small, fill, color=WHITE, width=330, height=300, big_size=150):
    """price-tag shape hanging from a hole"""
    key = ('tag', big, small, fill, color, width, height, big_size, SC)
    if key in _imgs: return _imgs[key]
    w, h = s(width), s(height)
    im = Image.new('RGBA', (w + s(8), h + s(8)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pts = torn_poly(w, h, s(4), 21, s(16))
    pts = [(x + s(4), y + s(4)) for x, y in pts]
    d.polygon(pts, fill=fill)
    # tag notch corners
    d.polygon([(s(4), s(4)), (s(4) + s(46), s(4)), (s(4), s(4) + s(46))], fill=(0, 0, 0, 0))
    d.polygon([(w + s(4), s(4)), (w + s(4) - s(46), s(4)), (w + s(4), s(4) + s(46))], fill=(0, 0, 0, 0))
    d.ellipse((w / 2 - s(9), s(22), w / 2 + s(9), s(40)), fill=(0, 0, 0, 0))
    f = font('bebas', big_size); tb = f.getbbox(big)
    d.text(((im.width - (tb[2] - tb[0])) / 2 - tb[0], s(height * 0.26) - tb[1]), big, font=f, fill=color)
    f2 = font('osw', 36); tb2 = f2.getbbox(small)
    d.text(((im.width - (tb2[2] - tb2[0])) / 2 - tb2[0], s(height * 0.26) + (tb[3] - tb[1]) + s(14) - tb2[1]), small, font=f2, fill=color)
    out = shadow(im, off=(6, 10), blur=9, alpha=0.4)
    _imgs[key] = out
    return out

def starburst(radius=520, color=YELLOW, points=22, seed=3):
    key = ('burst', radius, color, points, SC)
    if key in _imgs: return _imgs[key]
    r = s(radius); im = Image.new('RGBA', (2 * r + s(8), 2 * r + s(8)), (0, 0, 0, 0))
    rnd = random.Random(seed); pts = []
    for i in range(points * 2):
        a = i * math.pi / points
        rr = r if i % 2 == 0 else r * rnd.uniform(0.74, 0.8)
        pts.append((r + s(4) + rr * math.cos(a), r + s(4) + rr * math.sin(a)))
    ImageDraw.Draw(im).polygon(pts, fill=color)
    out = shadow(im, off=(6, 10), blur=10, alpha=0.3)
    _imgs[key] = out
    return out

def draw_string(canvas, x0, y0, x1, y1, color=(70, 50, 36, 230), width=3):
    d = ImageDraw.Draw(canvas)
    d.line((s(x0), s(y0), s(x1), s(y1)), fill=color, width=max(1, s(width)))

def rotate_about_top(im, angle, cx, top_y, lt_bob=0.0):
    """rotate im about its top-centre pivot (hanging from a string). returns (img, x, y) top-left to blit"""
    if abs(angle) < 0.05:
        return im, cx - im.width / 2, top_y
    rot = im.rotate(angle, resample=Image.BICUBIC, expand=True)
    # pivot (top-centre) relative to image centre
    px, py = 0, -im.height / 2
    a = math.radians(angle)
    rx = px * math.cos(a) + py * math.sin(a)
    ry = -px * math.sin(a) + py * math.cos(a)
    # image centre must be at (cx - rx, top_y - ry)
    ccx, ccy = cx - rx, top_y - ry
    return rot, ccx - rot.width / 2, ccy - rot.height / 2

def hanging(canvas, im, cx, top_y, lt, string_from=0, amp=8, freq=1.1, damp=0.8, drop_dist=700, pre=0.0):
    """element hanging on a string from the top of the frame, dropping in and swinging"""
    if lt < 0: return
    dy = drop(lt, 0.5, drop_dist)
    ang = swing(lt - 0.35, amp, freq, damp) if lt > 0.35 else 0
    rot, x, y = rotate_about_top(im, ang, s(cx), s(top_y) + s(dy))
    # string
    sx, sy = s(cx), s(top_y) + s(dy)
    d = ImageDraw.Draw(canvas)
    d.line((sx - s(1.5) * math.sin(math.radians(ang)) * 0, s(string_from), sx, sy), fill=(70, 50, 36, 230), width=max(1, s(3)))
    blit(canvas, rot, x, y)

def popin(canvas, im, cx, cy, lt, rot=0.0, dur=0.3, wob=1.0):
    if lt < 0: return
    sc = pop(lt, dur)
    r = rot + (wob * 6 * (1 - clamp(lt / dur)) if lt < dur else 0)
    blit_c(canvas, im, s(cx), s(cy), sc, r)

def slide_in(canvas, im, cx, cy, lt, frm='left', dur=0.35, dist=500, rot=0.0):
    if lt < 0: return
    u = ease_out(clamp(lt / dur))
    ox = (-dist if frm == 'left' else dist if frm == 'right' else 0) * (1 - u)
    oy = (-dist if frm == 'top' else dist if frm == 'bottom' else 0) * (1 - u)
    blit_c(canvas, im, s(cx + ox), s(cy + oy), 1.0, rot)

def road(canvas, y, color=(40, 44, 60, 255), dash=(240, 236, 226, 255), lt=0.0, speed=0):
    d = ImageDraw.Draw(canvas)
    d.rectangle((0, s(y), s(W), s(y + 70)), fill=color)
    off = int(s(speed * lt)) % s(80)
    for x in range(-s(80) + off, s(W) + s(80), s(80)):
        d.rectangle((x, s(y + 31), x + s(40), s(y + 39)), fill=dash)

def map_grid(canvas, lt=0.0):
    d = ImageDraw.Draw(canvas)
    for x in [160, 540, 900]:
        d.rectangle((s(x) - s(16), 0, s(x) + s(16), s(H)), fill=(255, 255, 255, 110))
    for y in [520, 1150, 1700]:
        d.rectangle((0, s(y) - s(16), s(W), s(y) + s(16)), fill=(255, 255, 255, 110))
    for x in [160, 540, 900]:
        for y in [520, 1150, 1700]:
            pass
    for (x, y, r) in [(330, 850, 54), (720, 1400, 70), (1000, 330, 44), (90, 1420, 48)]:
        d.ellipse((s(x - r), s(y - r), s(x + r), s(y + r)), fill=(150, 205, 140, 170))

def tft_display(width=720):
    key = ('tft', width, SC)
    if key in _imgs: return _imgs[key]
    w = s(width); h = int(w * 0.56)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w, h), radius=s(26), fill=(24, 24, 28, 255))
    d.rounded_rectangle((s(16), s(16), w - s(16), h - s(16)), radius=s(16), fill=(8, 10, 16, 255))
    # tacho arc
    cx, cy, r = w * 0.36, h * 0.6, h * 0.42
    d.arc((cx - r, cy - r, cx + r, cy + r), 150, 390, fill=(60, 64, 80, 255), width=s(14))
    d.arc((cx - r, cy - r, cx + r, cy + r), 150, 330, fill=(240, 90, 30, 255), width=s(14))
    f = font('bebas', 110); t = '86'; tb = f.getbbox(t)
    d.text((cx - (tb[2] - tb[0]) / 2 - tb[0], cy - (tb[3] - tb[1]) / 2 - tb[1] - s(6)), t, font=f, fill=(245, 245, 245))
    f2 = font('osw', 22); d.text((cx - s(22), cy + s(44)), 'km/h', font=f2, fill=(160, 160, 170))
    d.text((w * 0.64, h * 0.2), 'SPORT', font=font('osw', 30), fill=(240, 90, 30))
    d.text((w * 0.64, h * 0.4), 'MAPS', font=font('osw', 26), fill=(120, 200, 255))
    d.rounded_rectangle((w * 0.64, h * 0.58, w * 0.9, h * 0.8), radius=s(8), fill=(30, 60, 40, 255))
    d.line((w * 0.66, h * 0.76, w * 0.75, h * 0.66, w * 0.88, h * 0.72), fill=(90, 220, 120), width=s(5))
    d.text((w * 0.64, h * 0.84), 'N160 SS', font=font('osw', 22), fill=(200, 200, 210))
    out = shadow(im, off=(8, 12), blur=12, alpha=0.5)
    _imgs[key] = out
    return out

def signboard(text, width=820, height=230, fill=RED, color=WHITE):
    key = ('sign', text, width, height, fill, color, SC)
    if key in _imgs: return _imgs[key]
    w, h = s(width), s(height)
    im = Image.new('RGBA', (w + s(8), h + s(8)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(x + s(4), y + s(4)) for x, y in torn_poly(w, h, s(5), 17, s(16))], fill=fill)
    d.rectangle((s(22), s(22), w - s(14), h - s(14)), outline=(255, 255, 255, 200), width=s(4))
    f = font('osw', 96); tb = f.getbbox(text)
    d.text(((im.width - (tb[2] - tb[0])) / 2 - tb[0], (im.height - (tb[3] - tb[1])) / 2 - tb[1]), text, font=f, fill=color)
    out = shadow(im, off=(8, 12), blur=12, alpha=0.45)
    _imgs[key] = out
    return out

def spec_card(title, sub, width=430, height=130):
    key = ('spec', title, sub, width, height, SC)
    if key in _imgs: return _imgs[key]
    w, h = s(width), s(height)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w, h), radius=s(14), fill=(255, 253, 248, 255))
    d.text((s(22), s(18)), title, font=font('lora', 40), fill=INK)
    d.text((s(22), s(78)), sub, font=font('inters', 24), fill=(120, 110, 100))
    out = shadow(im, off=(2, 6), blur=10, alpha=0.18)
    _imgs[key] = out
    return out

# ---------- scenes ----------
# section boundaries (seconds) follow the VO (take 1 word timings)
SCENES = [
    ('hook', 0.00, 4.55, CREAM),
    ('present', 4.55, 8.45, NAVY),
    ('engine', 8.45, 17.25, KRAFT),
    ('modes', 17.25, 24.55, BLUE),
    ('crawl', 24.55, 30.30, GREEN),
    ('safety', 30.30, 34.85, MUSTARD),
    ('tech', 34.85, 41.15, CHAR),
    ('summary', 41.15, 45.00, RED),
    ('reveal', 45.00, 48.20, CREAM),
    ('cta', 48.20, END, PAPER),
]
TRANS = 0.32  # paper slide-in duration at scene change

def scene_hook(c, lt, dur):
    hanging(c, sticker('bike/cut_ss_official.png', 900), 540, 860, lt, amp=7, freq=1.0)
    popin(c, label('SIRF LOOKS NAHI,', NAVY, WHITE, size=62, seed=1), 540, 400, lt - 0.00, rot=-3)
    popin(c, label('FEATURES BHI AISE', YELLOW, INK, size=66, seed=2), 540, 520, lt - 1.44, rot=2)
    popin(c, label('JO AAPKO', WHITE, INK, size=50, seed=3), 400, 640, lt - 2.6, rot=-2)
    popin(c, label('SURPRISE KAR DENGE!', RED, WHITE, size=66, seed=4), 540, 760, lt - 2.96, rot=1)
    for i, (x, y, r) in enumerate([(150, 1000, 15), (930, 980, -20), (880, 1420, 10)]):
        popin(c, sticker('icons/tw_26a1.png', 120, outline=6), x, y, lt - 3.0 - i * 0.12, rot=r)

def scene_present(c, lt, dur):
    popin(c, label('PRESENTING THE ALL-NEW', WHITE, INK, size=46, seed=5, tape='top'), 540, 430, lt - 0.05, rot=-2)
    popin(c, sticker('icons/pulsar_logo.png', 560, outline=8), 540, 600, lt - (5.84 - 4.55), rot=-2)
    popin(c, label('N160 SS', YELLOW, INK, fnt='bebas', size=250, pad=(40, 0), seed=6), 540, 830, lt - (6.32 - 4.55), rot=-3, dur=0.34)
    popin(c, polaroid('bike/prod-190148-pulsar-n160-desktop-gallary1.jpg', 700, crop=(0.08, 0.0, 0.92, 1.0)), 540, 1250, lt - 0.2, rot=3, dur=0.34)

def scene_engine(c, lt, dur):
    road(c, 1470, lt=lt, speed=120)
    slide_in(c, polaroid('bike/prod-190154-pulsar-n160-desktop-gallary6.jpg', 540, crop=(0.0, 0.1, 1.0, 0.95)), 760, 1360, lt - 0.1, frm='right', dist=700, rot=-4)
    popin(c, script_text('Sabse pehle,', WHITE, 68), 540, 360, lt - 0.03)
    popin(c, sticker('icons/tw_2699.png', 230, outline=7), 850, 560, lt - (9.76 - 8.45), rot=0)
    popin(c, hang_tag('165cc', 'ENGINE', RED, width=360, height=320, big_size=150), 300, 580, lt - (10.4 - 8.45), rot=-4)
    popin(c, label('4-VALVE', YELLOW, INK, size=70, seed=7), 760, 780, lt - (11.2 - 8.45), rot=3)
    popin(c, hang_tag('18.5', 'PS POWER', GREEN, width=330, height=300, big_size=140), 300, 1000, lt - (13.92 - 8.45), rot=3)
    popin(c, label('DAMDAAR POWER!', RED, WHITE, size=60, seed=8), 730, 1060, lt - (15.92 - 8.45), rot=-2)
    popin(c, sticker('icons/tw_1f525.png', 150, outline=6), 600, 940, lt - (15.92 - 8.45) - 0.1, rot=8)

def scene_modes(c, lt, dur):
    popin(c, label('ISME MILTE HAIN', CREAM, INK, size=48, seed=9, tape='top'), 540, 360, lt - 0.02, rot=-2)
    popin(c, label('4 RIDE MODES', YELLOW, INK, size=96, seed=10), 540, 500, lt - (18.16 - 17.25), rot=2, dur=0.34)
    cards = [('ROAD', 'icons/tw_1f6e3.png', 19.44, 330, 800), ('RAIN', 'icons/tw_1f327.png', 20.16, 750, 800),
             ('SPORT', 'icons/tw_1f3c1.png', 20.8, 330, 1180), ('OFF-ROAD', 'icons/tw_1f3d4.png', 21.6, 750, 1180)]
    for i, (name, ic, t0, x, y) in enumerate(cards):
        popin(c, icon_card(name, ic, head='MODE %d' % (i + 1), head_fill=[NAVY, LIGHTBLUE, RED, GREEN][i], height=360), x, y, lt - (t0 - 17.25), rot=[-3, 2, 3, -2][i])
    popin(c, label('HAR CONDITION KE LIYE', CREAM, INK, size=40, seed=11), 400, 1430, lt - (22.48 - 17.25), rot=-2)
    popin(c, label('PERFECT!', GREEN, WHITE, size=62, seed=12), 860, 1440, lt - (23.6 - 17.25), rot=4)

def scene_crawl(c, lt, dur):
    road(c, 1130, lt=lt, speed=0)
    popin(c, label('TRAFFIC MEIN SMOOTH RIDING', CREAM, INK, size=48, seed=13, tape='top'), 540, 380, lt - 0.02, rot=-2)
    popin(c, sticker('icons/tw_1f6a6.png', 190, outline=6), 150, 980, lt - 0.1, rot=-4)
    for i, x in enumerate([720, 900, 1060]):
        popin(c, sticker('icons/tw_1f697.png', 160, outline=6), x, 1120, lt - 0.2 - i * 0.1, rot=0)
    # bike creeping forward slowly
    bx = 300 + 90 * clamp((lt - 1.6) / 4.0)
    bob = 2 * math.sin(lt * 6)
    popin(c, sticker('bike/cut_ss_official.png', 330), bx, 1040 + bob, lt - 0.3, rot=0)
    tx = 60 + 110 * clamp((lt - 1.7) / 3.6)
    popin(c, sticker('icons/tw_1f422.png', 150, outline=6), tx, 1095 + 3 * math.sin(lt * 9), lt - (26.24 - 24.55), rot=0)
    popin(c, label('CRAWL TECHNOLOGY', RED, WHITE, size=82, seed=14), 540, 640, lt - (26.24 - 24.55), rot=-2, dur=0.34)
    popin(c, script_text('city riding ko', WHITE, 62), 540, 780, lt - (28.16 - 24.55))
    popin(c, label('AUR BHI EASY!', YELLOW, INK, size=64, seed=15), 540, 1470, lt - (29.12 - 24.55), rot=2)

def scene_safety(c, lt, dur):
    # clothesline
    d = ImageDraw.Draw(c); d.line((0, s(560), s(W), s(590)), fill=(70, 50, 36, 230), width=s(4))
    popin(c, label('BETTER GRIP AUR SAFETY KE LIYE', NAVY, WHITE, size=44, seed=16, tape='corners'), 540, 400, lt - 0.02, rot=-1)
    popin(c, icon_card('CONTROL', 'icons/tw_1f4a8.png', head='TRACTION', head_fill=NAVY, width=400, height=420), 320, 830, lt - (31.92 - 30.3), rot=-3)
    popin(c, icon_card('ABS', 'icons/tabler_abs.png', head='DUAL-CHANNEL', head_fill=RED, width=400, height=420), 760, 830, lt - (33.12 - 30.3), rot=3)
    popin(c, sticker('icons/tw_1f6e1.png', 240, outline=7), 540, 1280, lt - 0.25, rot=-6)
    slide_in(c, polaroid('bike/prod-190150-pulsar-n160-desktop-gallary3.jpg', 520, crop=(0.05, 0.05, 0.95, 0.95)), 540, 1560, lt - (33.6 - 30.3), frm='bottom', dist=600, rot=3)

def scene_tech(c, lt, dur):
    popin(c, label('TECHNOLOGY LOVERS KE LIYE', CREAM, INK, size=46, seed=17, tape='top'), 540, 380, lt - 0.02, rot=-2)
    popin(c, tft_display(760), 540, 700, lt - (36.4 - 34.85), rot=-2, dur=0.36)
    popin(c, label('5-INCH TFT DISPLAY', YELLOW, INK, size=66, seed=18), 540, 960, lt - (36.9 - 34.85), rot=2)
    popin(c, sticker('icons/tabler_bluetooth.png', 130, outline=6), 220, 1140, lt - (38.28 - 34.85), rot=-8)
    popin(c, label('BLUETOOTH CONNECTIVITY', LIGHTBLUE, WHITE, size=52, seed=19), 620, 1140, lt - (38.28 - 34.85), rot=-2)
    popin(c, sticker('icons/tw_1f5fa.png', 170, outline=6), 220, 1330, lt - (39.68 - 34.85), rot=6)
    popin(c, label('GOOGLE MAPS MIRRORING', RED, WHITE, size=52, seed=20), 620, 1330, lt - (39.68 - 34.85), rot=2)

def scene_summary(c, lt, dur):
    popin(c, starburst(520, YELLOW), 540, 960, lt - 0.0, rot=0, dur=0.4)
    popin(c, label('TOH AB SIRF', NAVY, WHITE, size=60, seed=21), 540, 760, lt - 0.3, rot=-3)
    popin(c, label('POWER NAHI,', RED, WHITE, size=90, seed=22), 540, 900, lt - (41.84 - 41.15), rot=2)
    popin(c, label('TECHNOLOGY', NAVY, WHITE, size=84, seed=23), 540, 1050, lt - (43.12 - 41.15), rot=-2)
    popin(c, label('AUR CONTROL BHI!', WHITE, INK, size=70, seed=24), 540, 1190, lt - (43.92 - 41.15), rot=3)
    popin(c, sticker('icons/tw_26a1.png', 150, outline=6), 130, 640, lt - (43.12 - 41.15), rot=15)
    popin(c, sticker('icons/tw_26a1.png', 150, outline=6), 950, 1300, lt - (43.92 - 41.15), rot=-15)

def scene_reveal(c, lt, dur):
    popin(c, script_text('The All-New', INK, 84, fnt='lorai'), 540, 400, lt - 0.03)
    popin(c, label('PULSAR N160 SS', INK, WHITE, size=88, seed=25), 540, 520, lt - (45.84 - 45.0), rot=-2, dur=0.34)
    hanging(c, sticker('bike/cut_ss_official.png', 820, outline=12), 540, 640, lt - (45.84 - 45.0) - 0.1, amp=5, freq=1.0)
    specs = [('165cc  4-Valve', '18.5 PS  ·  Ride-by-wire', 46.4), ('4 Ride Modes', 'Road · Rain · Sport · Off-Road', 46.65),
             ('Traction Control', 'Dual-Channel ABS · Crawl Tech', 46.9), ('5" TFT Display', 'Bluetooth · Google Maps mirroring', 47.15)]
    for i, (t, sb, t0) in enumerate(specs):
        slide_in(c, spec_card(t, sb, width=440, height=130), 300 + (i % 2) * 480, 1180 + (i // 2) * 160, lt - (t0 - 45.0), frm='bottom', dist=300, dur=0.3)

def scene_cta(c, lt, dur):
    map_grid(c, lt)
    hanging(c, signboard('CENTRAL BAJAJ', 840, 230), 540, 560, lt - (49.6 - 48.2) + 0.25, amp=4, freq=0.9, string_from=0)
    popin(c, label('EXPERIENCE IT TODAY AT', NAVY, WHITE, size=50, seed=26, tape='top'), 540, 400, lt - 0.02, rot=-2)
    popin(c, sticker('icons/tw_1f4cd.png', 170, outline=6), 540, 920, lt - (50.0 - 48.2), rot=0)
    popin(c, label('RATLAM', YELLOW, INK, size=64, seed=27), 540, 1060, lt - (50.2 - 48.2), rot=3)
    popin(c, sticker('bike/cut_ss_official.png', 540), 540, 1280, lt - (50.6 - 48.2), rot=-2, dur=0.36)
    popin(c, sticker('icons/pulsar_logo.png', 360, outline=6), 540, 1470, lt - (51.0 - 48.2), rot=0)

SCENE_FN = {'hook': scene_hook, 'present': scene_present, 'engine': scene_engine, 'modes': scene_modes, 'crawl': scene_crawl,
            'safety': scene_safety, 'tech': scene_tech, 'summary': scene_summary, 'reveal': scene_reveal, 'cta': scene_cta}

def render_scene(idx, t):
    name, t0, t1, col = SCENES[idx]
    lt = t - t0
    c = bg_frame(col, lt, t1 - t0, strength=0.5 if col in (NAVY, CHAR) else 0.6)
    SCENE_FN[name](c, lt, t1 - t0)
    return c

def frame(t):
    idx = 0
    for i, sc in enumerate(SCENES):
        if t >= sc[1]: idx = i
    name, t0, t1, col = SCENES[idx]
    cur = render_scene(idx, t)
    if idx > 0 and t - t0 < TRANS:
        # new paper sheet slides over the previous scene (alternating direction)
        prev = render_scene(idx - 1, t0 - 0.0001)
        u = ease_out((t - t0) / TRANS)
        direction = ['bottom', 'right', 'left', 'top'][idx % 4]
        ox = oy = 0
        if direction == 'bottom': oy = int(s(H) * (1 - u))
        elif direction == 'top': oy = -int(s(H) * (1 - u))
        elif direction == 'right': ox = int(s(W) * (1 - u))
        else: ox = -int(s(W) * (1 - u))
        sh = Image.new('RGBA', prev.size, (0, 0, 0, 0))
        ImageDraw.Draw(sh).rectangle((ox - s(40), oy - s(40), ox + s(W) + s(40), oy + s(H) + s(40)), fill=(0, 0, 0, 120))
        sh = sh.filter(ImageFilter.GaussianBlur(s(18)))
        prev.alpha_composite(sh)
        blit(prev, cur, ox, oy)
        return prev
    return cur

def main():
    global SC
    ap = argparse.ArgumentParser()
    ap.add_argument('--scale', type=float, default=1.0)
    ap.add_argument('--fps', type=int, default=30)
    ap.add_argument('--start', type=float, default=0.0)
    ap.add_argument('--end', type=float, default=END)
    ap.add_argument('--out', default='out.mp4')
    ap.add_argument('--stills', default=None)
    ap.add_argument('--crf', type=int, default=17)
    a = ap.parse_args()
    SC = a.scale
    if a.stills:
        for t in [float(x) for x in a.stills.split(',')]:
            frame(t).convert('RGB').save(os.path.join(HERE, 'still_%05.2f.png' % t))
        return
    n0, n1 = int(round(a.start * a.fps)), int(round(a.end * a.fps))
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % (s(W), s(H)), '-r', str(a.fps), '-i', '-',
           '-c:v', 'libx264', '-preset', 'medium', '-crf', str(a.crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', a.out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for n in range(n0, n1):
        im = frame(n / a.fps).convert('RGB')
        p.stdin.write(im.tobytes())
        if (n - n0) % 50 == 0: print('frame', n, '/', n1, flush=True)
    p.stdin.close(); p.wait()

if __name__ == '__main__':
    main()
