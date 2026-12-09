"""Atlas - Warren Buffett documentary edit (MagnatesMedia-style motion graphics), 16:9.
Design space 1920x1080, rendered at --scale (2 -> 3840x2160), 60 fps. VO timings come from Magnific word alignment.
Usage: python3 edit.py --out out.mp4 [--scale 2 --fps 60] [--start S --end E] [--stills t1,t2,...]
"""
import argparse, math, os, subprocess
import numpy as np
import skia

HERE = os.path.dirname(os.path.abspath(__file__))
GD = os.path.join(HERE, 'graded'); FD = os.path.join(HERE, 'fonts')
W, H = 1920, 1080
OFF = 1.0                      # VO starts at video time OFF
VO_END = 229.72
END = OFF + VO_END + 3.2
def v(x): return x + OFF       # VO time -> video time

# ---------------- palette (one colour: gold on warm ink) ----------------
def hexc(h, a=1.0):
    h = h.lstrip('#'); return skia.ColorSetARGB(int(max(0, min(1, a)) * 255), int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
INK, GOLD, CREAM, DIM = '#0C0B09', '#E3A93B', '#F1E7D2', '#8C826F'

# ---------------- fonts ----------------
TF = {k: skia.Typeface.MakeFromFile(os.path.join(FD, f)) for k, f in {
    'anton': 'Anton.ttf', 'bebas': 'BebasNeue.ttf', 'mono': 'CourierPrime-Regular.ttf', 'monob': 'CourierPrime-Bold.ttf',
    'serif': 'PlayfairDisplay-SemiBold.ttf', 'serifi': 'PlayfairDisplay-Italic.ttf', 'tm': 'InterTight-Medium.ttf',
    'tx': 'InterTight-ExtraBold.ttf', 'cin': 'Cinzel-ExtraBold.ttf'}.items()}
_fc = {}
def font(k, size):
    key = (k, round(size, 1))
    if key not in _fc:
        f = skia.Font(TF[k], size); f.setEdging(skia.Font.Edging.kAntiAlias); f.setSubpixel(True)
        f.setHinting(skia.FontHinting.kNone); _fc[key] = f
    return _fc[key]

# ---------------- easing / math ----------------
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def prog(t, a, b): return clamp((t - a) / (b - a)) if b > a else float(t >= a)
def lerp(a, b, u): return a + (b - a) * u
def eo3(u): return 1 - (1 - u) ** 3
def eo5(u): return 1 - (1 - u) ** 5
def ei3(u): return u ** 3
def eio3(u): return 4 * u ** 3 if u < .5 else 1 - (-2 * u + 2) ** 3 / 2
def eio2(u): return 2 * u * u if u < .5 else 1 - (-2 * u + 2) ** 2 / 2
def eback(u, s=1.4): u -= 1; return u * u * ((s + 1) * u + s) + 1
def ein(t, a, d=0.5, e=eo3): return e(prog(t, a, a + d))       # eased-in progress from time a
def fade(t, a, b, fi=0.35, fo=0.35): return min(prog(t, a, a + fi), 1 - prog(t, b - fo, b))

# ---------------- primitives ----------------
def P(col, a=1.0, **kw): return skia.Paint(AntiAlias=True, Color=hexc(col, a), **kw)
def SP(col, w, a=1.0, **kw):
    return skia.Paint(AntiAlias=True, Color=hexc(col, a), Style=skia.Paint.kStroke_Style, StrokeWidth=w,
                      StrokeCap=skia.Paint.kRound_Cap, StrokeJoin=skia.Paint.kRound_Join, **kw)
def R(x, y, w, h): return skia.Rect.MakeXYWH(x, y, w, h)
SAMP = skia.SamplingOptions(skia.FilterMode.kLinear)

_img = {}
def IM(name):
    if name not in _img:
        p = os.path.join(GD, name + ('.png' if name.startswith(('cut_', 'grain')) else '.jpg'))
        _img[name] = skia.Image.open(p)
    return _img[name]

_blur = {}
def IMB(name, sigma):
    key = (name, max(1, int(round(sigma))))
    if key not in _blur:
        im = IM(name); sf = skia.Surface(im.width(), im.height()); cc = sf.getCanvas()
        p = skia.Paint(); p.setImageFilter(skia.ImageFilters.Blur(key[1], key[1], skia.TileMode.kClamp))
        cc.drawImage(im, 0, 0, SAMP, p); _blur[key] = sf.makeImageSnapshot()
    return _blur[key]

_vig = {}
def VIG(a):
    a = round(a * 20) / 20
    if a not in _vig:
        sf = skia.Surface(960, 540); cc = sf.getCanvas(); cc.clear(skia.ColorTRANSPARENT); cc.scale(0.5, 0.5)
        sh = skia.GradientShader.MakeRadial(skia.Point(W / 2, H / 2), 1150, [hexc(INK, 0), hexc(INK, 0), hexc(INK, a)], [0, 0.45, 1])
        cc.drawRect(R(0, 0, W, H), skia.Paint(Shader=sh)); _vig[a] = sf.makeImageSnapshot()
    return _vig[a]

def tw(s, f, track=0.0):
    return f.measureText(s) + track * (len(s) - 1) if track else f.measureText(s)

def text(c, s, x, y, f, col, a=1.0, align='l', track=0.0, paint=None):
    p = paint or P(col, a); w = tw(s, f, track)
    if align == 'c': x -= w / 2
    elif align == 'r': x -= w
    if not track: c.drawString(s, x, y, f, p); return w
    for ch in s:
        c.drawString(ch, x, y, f, p); x += f.measureText(ch) + track
    return w

def capH(f): return f.getMetrics().fCapHeight

# ---------------- image helpers ----------------
def plate(c, name, t, a, b, z0=1.04, z1=1.14, dx=0.0, dy=0.0, alpha=1.0, blur=0.0, dark=0.0):
    """Ken-Burns cover-fit plate. dx,dy: pan in px over the shot."""
    im = IM(name); u = eio2(prog(t, a, b)) * 0.85 + prog(t, a, b) * 0.15
    z = lerp(z0, z1, u); s = max(W / im.width(), H / im.height()) * z
    c.save(); c.translate(W / 2 + dx * (u - .5), H / 2 + dy * (u - .5)); c.scale(s, s)
    p = skia.Paint(); p.setAlphaf(clamp(alpha))
    if blur > 0.3: im = IMB(name, blur / s)
    c.drawImage(im, -im.width() / 2, -im.height() / 2, SAMP, p); c.restore()
    if dark > 0: c.drawRect(R(0, 0, W, H), P(INK, dark * alpha))

def bg_dark(c, alpha=1.0, z=1.0):
    im = IM('bg_dark'); p = skia.Paint(); p.setAlphaf(alpha)
    c.save(); c.translate(W / 2, H / 2); c.scale(z, z); c.drawImage(im, -W / 2, -H / 2, SAMP, p); c.restore()

def cutout(c, name, cx, by, h, alpha=1.0, shadow=0.85, flip=False):
    """draw cutout with its bottom-centre at (cx, by) and height h."""
    im = IM(name); s = h / im.height()
    c.save(); c.translate(cx, by)
    if flip: c.scale(-1, 1)
    c.scale(s, s)
    if shadow > 0:
        sh = IM(name + '_shadow'); pad = (sh.width() - im.width()) / 2
        p = skia.Paint(); p.setAlphaf(clamp(alpha * shadow))
        c.drawImage(sh, -im.width() / 2 - pad + 18 / s, -im.height() - pad + 22 / s, SAMP, p)
    p = skia.Paint(); p.setAlphaf(clamp(alpha))
    c.drawImage(im, -im.width() / 2, -im.height(), SAMP, p); c.restore()

def vignette(c, a=0.6):
    c.drawImageRect(VIG(a), R(0, 0, W, H), SAMP, skia.Paint())

def grad_bottom(c, a=0.85, h=520):
    sh = skia.GradientShader.MakeLinear([skia.Point(0, H - h), skia.Point(0, H)], [hexc(INK, 0), hexc(INK, a)])
    c.drawRect(R(0, H - h, W, h), skia.Paint(Shader=sh))

# ---------------- type animations ----------------
def t_rise(c, s, x, y, f, col, u, align='c', track=0.0, a=1.0):
    """mask rise: text slides up from behind its baseline."""
    if u <= 0: return
    w = tw(s, f, track); ch = capH(f); x0 = x - w / 2 if align == 'c' else (x - w if align == 'r' else x)
    c.save(); c.clipRect(R(x0 - 40, y - ch * 1.35, w + 80, ch * 1.62))
    text(c, s, x, y + (1 - eo5(u)) * ch * 1.4, f, col, a, align, track); c.restore()

def t_track(c, s, x, y, f, col, u, align='c', tr0=40, tr1=0, a=1.0):
    if u <= 0: return
    text(c, s, x, y, f, col, a * clamp(u * 1.6), align, lerp(tr0, tr1, eo5(u)))

def t_blur(c, s, x, y, f, col, u, align='c', track=0.0, a=1.0, rise=14):
    if u <= 0: return
    e = eo3(u); p = P(col, a * clamp(u * 1.4)); b = (1 - e) * 12
    if b > 0.3: p.setImageFilter(skia.ImageFilters.Blur(b, b))
    text(c, s, x, y + (1 - e) * rise, f, col, align=align, track=track, paint=p)

def t_type(c, s, x, y, f, col, t, a0, cps=22, a=1.0, align='l', caret=True):
    n = int(clamp((t - a0) * cps, 0, len(s)))
    if t < a0: return
    full = tw(s, f); x0 = x - full / 2 if align == 'c' else x
    text(c, s[:n], x0, y, f, col, a)
    if caret and (n < len(s) or int(t * 2.2) % 2 == 0):
        cw = tw(s[:n], f); c.drawRect(R(x0 + cw + 4, y - capH(f) * 1.05, f.getSize() * 0.5, capH(f) * 1.25), P(col, a * 0.9))

def t_pop(c, s, x, y, f, col, u, align='c', a=1.0):
    if u <= 0: return
    k = lerp(1.25, 1.0, eo5(u)); c.save(); c.translate(x, y - capH(f) / 2); c.scale(k, k)
    text(c, s, 0, capH(f) / 2, f, col, a * clamp(u * 2.5), align); c.restore()

def hero(c, lines, cx, cy, size, t, times, cols=None, lead=1.04, style='rise', font_k='anton', track=0.0):
    """multi-line heavy condensed block, each line with its own in-time."""
    f = font(font_k, size); ch = capH(f); gap = size * lead
    y0 = cy - (len(lines) - 1) * gap / 2 + ch / 2
    for i, s in enumerate(lines):
        u = prog(t, times[i], times[i] + 0.55); col = (cols[i] if cols else CREAM)
        fn = {'rise': t_rise, 'blur': t_blur, 'pop': t_pop}[style]
        fn(c, s, cx, y0 + i * gap, f, col, u) if style != 'blur' else t_blur(c, s, cx, y0 + i * gap, f, col, u, track=track)

def label(c, s, x, y, u, size=30, col=INK, bgc=CREAM, align='l', a=1.0):
    """archival label box (Courier on cream), wipes open left->right."""
    if u <= 0: return
    f = font('monob', size); w = tw(s, f) + size * 1.1; h = size * 1.55
    x0 = x - w / 2 if align == 'c' else (x - w if align == 'r' else x)
    e = eo5(u); c.save(); c.clipRect(R(x0, y - h / 2, w * e, h))
    c.drawRect(R(x0, y - h / 2, w, h), P(bgc, a)); text(c, s, x0 + size * 0.55, y + capH(f) / 2, f, col, a); c.restore()

def pin_label(c, s, px, py, lx, ly, u, size=28, align='l'):
    """dot at (px,py), line to label at (lx,ly)."""
    if u <= 0: return
    e1 = eo3(clamp(u * 2)); e2 = clamp(u * 2 - 0.6)
    c.drawCircle(px, py, 9 * eo5(clamp(u * 3)), P(GOLD)); c.drawCircle(px, py, 20 * eo5(clamp(u * 3)), SP(GOLD, 2, 0.7))
    c.drawLine(px, py, lerp(px, lx, e1), lerp(py, ly, e1), SP(GOLD, 3))
    label(c, s, lx + (8 if align == 'l' else -8), ly, e2, size, align=align)

def hbox(c, x, y, w, h, u, col=GOLD, sw=5):
    """highlight box that draws itself."""
    if u <= 0: return
    per = 2 * (w + h); L = per * eo3(u)
    path = skia.Path(); path.moveTo(x, y); path.lineTo(x + w, y); path.lineTo(x + w, y + h); path.lineTo(x, y + h); path.close()
    p = SP(col, sw); p.setPathEffect(skia.DashPathEffect.Make([L, per], 0)); c.drawPath(path, p)

def stamp(c, s, x, y, t, a0, size=120, rot=-8, col=GOLD):
    if t < a0: return
    u = prog(t, a0, a0 + 0.28); k = lerp(1.9, 1.0, eo5(u)); f = font('anton', size)
    w = tw(s, f, 6) + size * 0.6; h = capH(f) + size * 0.5
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(k, k)
    al = clamp(u * 3)
    c.drawRRect(skia.RRect.MakeRectXY(R(-w / 2, -h / 2, w, h), 10, 10), SP(col, size * 0.07, al))
    c.drawRRect(skia.RRect.MakeRectXY(R(-w / 2 + 14, -h / 2 + 14, w - 28, h - 28), 6, 6), SP(col, size * 0.025, al * 0.8))
    text(c, s, 0, capH(f) / 2, f, col, al, 'c', 6); c.restore()

def chapter_tag(c, t, a0, num, title):
    if not (a0 <= t < a0 + 4.2): return
    u = prog(t, a0, a0 + 0.7); o = 1 - prog(t, a0 + 3.4, a0 + 4.2)
    f1 = font('monob', 22); f2 = font('anton', 46)
    x, y = 90, 120
    c.drawRect(R(x, y - 46, 6, 96 * eo5(u)), P(GOLD, o))
    text(c, f'CHAPTER {num}', x + 26, y - 18, f1, GOLD, o * clamp(u * 2), track=4)
    c.save(); c.clipRect(R(x + 20, y - 8, 1200, 64)); text(c, title, x + 26, y + 40 + (1 - eo5(u)) * 60, f2, CREAM, o); c.restore()

def text_mask_plate(c, s, cx, cy, size, name, t, a, b, u=1.0, track=4, z0=1.15, z1=1.3, dx=-260):
    """giant text with footage showing through the letters."""
    f = font('anton', size); w = tw(s, f, track)
    c.saveLayer(None, None)
    plate(c, name, t, a, b, z0, z1, dx=dx)
    p = skia.Paint(); p.setBlendMode(skia.BlendMode.kDstIn)
    c.saveLayer(None, p)
    c.save(); c.translate(cx, cy + capH(f) / 2); k = lerp(1.08, 1.0, eo5(u)); c.scale(k, k)
    text(c, s, -w / 2, 0, f, CREAM, clamp(u * 1.5), align='l', track=track); c.restore()
    c.restore()
    c.restore()

def counter(c, val, fmt, x, y, size, col=GOLD, align='c', k='anton'):
    text(c, fmt(val), x, y, font(k, size), col, align=align)

def dollar_icon_line(c, x0, y0, x1, y1, u, col=GOLD, w=6):
    if u <= 0: return
    c.drawLine(x0, y0, lerp(x0, x1, u), lerp(y0, y1, u), SP(col, w))

def arrow(c, x0, y0, x1, y1, u, col=GOLD, w=5, head=22):
    if u <= 0: return
    e = eo3(u); xe, ye = lerp(x0, x1, e), lerp(y0, y1, e)
    c.drawLine(x0, y0, xe, ye, SP(col, w)); ang = math.atan2(y1 - y0, x1 - x0)
    for s_ in (-1, 1):
        c.drawLine(xe, ye, xe - head * math.cos(ang + s_ * 0.5), ye - head * math.sin(ang + s_ * 0.5), SP(col, w))

def gear_path(cx, cy, r, teeth=10, depth=0.18, rot=0.0):
    p = skia.Path(); n = teeth * 4
    for i in range(n + 1):
        a = rot + 2 * math.pi * i / n; rr = r * (1 + depth) if (i % 4) in (1, 2) else r
        x, y = cx + rr * math.cos(a), cy + rr * math.sin(a)
        p.moveTo(x, y) if i == 0 else p.lineTo(x, y)
    p.close(); p.addCircle(cx, cy, r * 0.42); p.setFillType(skia.PathFillType.kEvenOdd); return p

def person_icon(c, cx, by, h, col=CREAM, a=1.0):
    c.drawCircle(cx, by - h * 0.78, h * 0.17, P(col, a))
    c.drawRRect(skia.RRect.MakeRectXY(R(cx - h * 0.27, by - h * 0.56, h * 0.54, h * 0.56), h * 0.2, h * 0.2), P(col, a))

# =====================================================================
#                               SHOTS
# =====================================================================
SHOTS = []   # (start, fn, transition_in, trans_dur)
def shot(start, tr='fade', d=0.5):
    def deco(fn): SHOTS.append((start, fn, tr, d)); return fn
    return deco

# ---------- COLD OPEN ----------
@shot(0.0, 'cut')
def s_date(c, t):
    plate(c, 'g_chair', t, 0.0, v(2.6), 1.18, 1.10, alpha=ein(t, 0.1, 1.6), dark=0.45)
    vignette(c, 0.8)
    f = font('monob', 64)
    t_type(c, '1 DECEMBER, 2026', W / 2, H / 2 + 10, f, CREAM, t, v(0.1), cps=12, align='c')
    t_blur(c, 'OMAHA, NEBRASKA', W / 2, H / 2 + 90, font('mono', 30), GOLD, prog(t, v(1.3), v(2.1)), track=8)

@shot(v(2.6), 'fade', 0.6)
def s_name(c, t):
    a, b = v(2.6), v(7.9)
    bg_dark(c, z=lerp(1.0, 1.06, prog(t, a, b)))
    u = prog(t, v(4.45), v(5.2)); f = font('anton', 300)
    dr = lerp(-30, 30, prog(t, a, b))
    t_track(c, 'WARREN', W / 2 + dr, 470, f, CREAM, u, tr0=60, tr1=14, a=0.95)
    t_track(c, 'BUFFETT', W / 2 + dr, 790, f, GOLD, prog(t, v(4.75), v(5.5)), tr0=60, tr1=14)
    cutout(c, 'cut_buffett_usa', W / 2 - dr * 1.8, H + 10, lerp(860, 900, prog(t, a, b)), alpha=ein(t, a, 0.9))
    grad_bottom(c, 0.7, 260)
    label(c, '1930  —  2026', W / 2, 960, prog(t, v(5.6), v(6.2)), 34, align='c')
    t_blur(c, "THE WORLD'S GREATEST INVESTOR", W / 2, 1030, font('mono', 26), GOLD, prog(t, v(2.9), v(3.7)), track=6)

@shot(v(7.9), 'push', 0.5)
def s_fortune(c, t):
    a, b = v(7.9), v(15.95)
    plate(c, 'g_trading', t, a, b, 1.1, 1.22, dx=-120, dark=0.62, blur=6)
    vignette(c, 0.75)
    t_blur(c, 'LEFT BEHIND', W / 2, 330, font('mono', 34), CREAM, prog(t, v(7.95), v(8.6)), track=10)
    u = eo3(prog(t, v(8.6), v(11.0)))
    counter(c, 160 * u, lambda x: f'${x:,.0f} BILLION', W / 2, 560, 200)
    hbox(c, W / 2 - 700, 360, 1400, 260, prog(t, v(10.3), v(11.3)), CREAM, 3)
    u2 = eo3(prog(t, v(12.85), v(14.3)))
    if t > v(11.4):
        t_blur(c, '≈ IN RUPEES', W / 2, 740, font('mono', 30), GOLD, prog(t, v(11.4), v(12.0)), track=8)
        counter(c, 13 * u2, lambda x: f'₹{x:,.0f} LAKH CRORE+', W / 2, 880, 120, CREAM)

@shot(v(15.95), 'blur', 0.5)
def s_twist(c, t):
    a, b = v(15.95), v(21.4)
    plate(c, 'g_will', t, a, b, 1.08, 1.25, dx=160, dark=0.35)
    vignette(c, 0.7)
    t_pop(c, 'BUT...', W / 2, 330, font('anton', 150), GOLD, prog(t, v(16.0), v(16.4)))
    a2 = 1 - prog(t, v(17.4), v(17.7))
    if a2 < 1:
        hero(c, ['HIS CHILDREN GET', 'ALMOST NOTHING'], W / 2, 560, 150, t, [v(17.55), v(18.3)], [CREAM, GOLD])
    stamp(c, 'NOT FOR THE KIDS', W / 2 + 330, 860, t, v(20.2), 70, -6)

@shot(v(21.4), 'fade', 0.6)
def s_why(c, t):
    a, b = v(21.4), v(27.15)
    bg_dark(c)
    x = lerp(1380, 1340, prog(t, a, b))
    cutout(c, 'cut_buffett_ku', x, H + 20, lerp(1000, 1040, prog(t, a, b)), alpha=ein(t, a, 0.8) * 0.95)
    sh = skia.GradientShader.MakeLinear([skia.Point(700, 0), skia.Point(1300, 0)], [hexc(INK, 0.85), hexc(INK, 0)])
    c.drawRect(R(0, 0, 1300, H), skia.Paint(Shader=sh))
    f = font('anton', 110)
    rows = [('A MAN WHO', v(21.45)), ('MADE MONEY', v(22.8)), ('ALL HIS LIFE...', v(23.2))]
    for i, (s, ta) in enumerate(rows):
        t_rise(c, s, 140, 330 + i * 120, f, CREAM, prog(t, ta, ta + 0.5), align='l')
    t_rise(c, 'WHY GIVE IT AWAY?', 140, 760, font('anton', 120), GOLD, prog(t, v(24.6), v(25.2)), align='l')

@shot(v(27.15), 'zoom', 0.5)
def s_title(c, t):
    a = v(27.15)
    bg_dark(c, z=lerp(1.08, 1.0, prog(t, a, a + 4)))
    u = prog(t, a + 0.1, a + 0.9)
    c.drawLine(W / 2 - 520 * eo5(u), 360, W / 2 + 520 * eo5(u), 360, SP(GOLD, 3))
    t_blur(c, 'AN ATLAS STORY', W / 2, 330, font('mono', 30), GOLD, u, track=12)
    f = font('anton', 150)
    t_rise(c, 'THE MAN WHO', W / 2, 540, f, CREAM, prog(t, a + 0.25, a + 0.9))
    t_rise(c, 'GAVE IT ALL AWAY', W / 2, 700, f, GOLD, prog(t, a + 0.5, a + 1.15))
    u2 = prog(t, a + 1.0, a + 1.8); c.drawLine(W / 2 - 520 * eo5(u2), 770, W / 2 + 520 * eo5(u2), 770, SP(GOLD, 3))
    # light sweep
    sx = lerp(-600, W + 600, ei3(prog(t, a + 0.9, a + 2.4)))
    sh = skia.GradientShader.MakeLinear([skia.Point(sx - 220, 0), skia.Point(sx + 220, 0)],
                                         [hexc(CREAM, 0), hexc(CREAM, 0.16), hexc(CREAM, 0)])
    p = skia.Paint(Shader=sh); p.setBlendMode(skia.BlendMode.kPlus); c.drawRect(R(0, 400, W, 340), p)

# ---------- CHAPTER 1: THE PAPERBOY ----------
@shot(v(29.9), 'dip', 0.9)
def s_omaha(c, t):
    a, b = v(29.9), v(37.9)
    plate(c, 'g_omaha1930', t, a, b, 1.02, 1.16, dx=-140, dark=0.15)
    vignette(c, 0.65)
    f = font('serif', 230)
    u = prog(t, v(31.0), v(31.8))
    a1 = 1 - prog(t, v(34.9), v(35.4))
    t_rise(c, '1930', W / 2, 620, f, CREAM, u, a=a1)
    pin_label(c, 'OMAHA, NEBRASKA', 1180, 520, 1320, 420, prog(t, v(33.9), v(34.9)) * a1, 30)
    hero(c, ['NOT LIKE', 'OTHER KIDS'], W / 2, 560, 170, t, [v(35.5), v(36.3)], [CREAM, GOLD])
    chapter_tag(c, t, v(30.2), 1, 'THE PAPERBOY')

@shot(v(37.9), 'push', 0.5)
def s_lemon(c, t):
    a, b = v(37.9), v(40.5)
    plate(c, 'g_lemonade', t, a, b, 1.06, 1.16, dx=120, dy=-40, dark=0.1)
    vignette(c, 0.6)
    pin_label(c, 'LEMONADE', 520, 520, 240, 300, prog(t, v(37.95), v(38.7)), 34, 'l')
    pin_label(c, 'GOLF BALLS', 1160, 300, 1420, 200, prog(t, v(39.2), v(39.9)), 34, 'l')

@shot(v(40.5), 'push', 0.5)
def s_paperboy(c, t):
    a, b = v(40.5), v(42.4)
    u = eio2(prog(t, a - 0.3, b + 0.3))
    z = lerp(1.16, 1.06, u)
    plate(c, 'g_paperboy', t, a - 0.3, b + 0.3, 1.16, 1.06, blur=10, dark=0.3)
    s0 = max(W / 2688, H / 1520) * z; ci = (1150, 1000)        # boy centre in source-image px
    X, Y = W / 2 + (ci[0] - 1344) * s0, H / 2 + (ci[1] - 760) * s0
    k = lerp(1.06, 1.14, u); im = IM('cut_paperboy')
    c.save(); c.translate(X + lerp(-20, 30, u), Y); c.scale(s0 * k, s0 * k); c.translate(-(ci[0] - 517), -(ci[1] - 328))
    c.drawImage(im, 0, 0, SAMP, skia.Paint()); c.restore()
    vignette(c, 0.6)
    label(c, 'NEWSPAPERS, DOOR TO DOOR', 120, 930, prog(t, v(40.9), v(41.6)), 34)

@shot(v(42.4), 'push', 0.5)
def s_barber(c, t):
    a, b = v(42.4), v(46.4)
    plate(c, 'g_barber', t, a, b, 1.04, 1.18, dx=-200, dy=40)
    vignette(c, 0.6)
    k = lerp(1.04, 1.18, eio2(prog(t, a, b)))
    hbox(c, 1290, 170, 270, 560, prog(t, v(44.8), v(45.6)), GOLD, 6)
    label(c, 'PINBALL MACHINES', 1270, 790, prog(t, v(45.0), v(45.6)), 32, align='r')
    label(c, 'IN BARBER SHOPS', 120, 950, prog(t, v(43.8), v(44.5)), 32)

@shot(v(46.4), 'zoom', 0.5)
def s_cert(c, t):
    a, b = v(46.4), v(50.4)
    plate(c, 'g_certificate', t, a, b, 1.05, 1.32, dx=-80, dy=30, dark=0.2)
    vignette(c, 0.65)
    stamp(c, 'AGE 11', 420, 300, t, v(46.9), 110, -8)
    label(c, 'HIS FIRST STOCK', 1500, 900, prog(t, v(49.3), v(49.9)), 36, align='c')

@shot(v(50.4), 'fade', 0.4)
def s_chart1(c, t):
    a, b = v(50.4), v(57.8)
    bg_dark(c, z=lerp(1.0, 1.05, prog(t, a, b)))
    X0, X1, Y0, Y1 = 260, 1660, 860, 230; vmax = 210
    def px(xn, val): return lerp(X0, X1, xn), lerp(Y0, Y1, val / vmax)
    gu = ein(t, a, 0.6)
    for i in range(6):
        y = lerp(Y0, Y1, i / 5); c.drawLine(X0, y, lerp(X0, X1, gu), y, SP(DIM, 1, 0.35))
    c.drawLine(X0, Y0, X1 * gu + X0 * (1 - gu), Y0, SP(DIM, 2, 0.8))
    text(c, 'CITIES SERVICE PREFERRED  ·  1942', X0, 170, font('monob', 28), DIM, gu)
    pts = [(0.0, 38), (0.16, 27), (0.32, 40)]
    # buy -> fall -> sell (solid)
    segs = [(pts[0], pts[1], v(50.5), v(51.4)), (pts[1], pts[2], v(52.3), v(53.7))]
    for (p0, p1, ta, tb) in segs:
        u = eo3(prog(t, ta, tb))
        if u > 0:
            x0, y0 = px(*p0); x1, y1 = px(*p1)
            c.drawLine(x0, y0, lerp(x0, x1, u), lerp(y0, y1, u), SP(GOLD, 7))
    # missed run to $200 (dashed)
    u = eo3(prog(t, v(55.2), v(57.0)))
    if u > 0:
        x0, y0 = px(*pts[2]); x1, y1 = px(1.0, 200)
        p = SP(CREAM, 5, 0.9); p.setPathEffect(skia.DashPathEffect.Make([18, 14], 0))
        path = skia.Path(); path.moveTo(x0, y0)
        for k in range(1, 41):
            q = k / 40 * u; xx = lerp(x0, x1, q); yy = lerp(y0, y1, q ** 1.8) - math.sin(q * 25) * 12 * q
            path.lineTo(xx, yy)
        c.drawPath(path, p)
    def mark(pt, s, ta, dy=-60, col=GOLD):
        uu = prog(t, ta, ta + 0.4)
        if uu <= 0: return
        x, y = px(*pt); c.drawCircle(x, y, 12 * eo5(uu), P(col)); label(c, s, x, y + dy, uu, 28, align='c')
    mark(pts[0], 'BOUGHT  $38', v(50.5))
    mark(pts[1], 'FELL TO $27', v(51.3), 70)
    mark(pts[2], 'SOLD  $40', v(53.6), -70)
    if u > 0.98:
        x1, y1 = px(1.0, 200); c.drawCircle(x1, y1, 14, P(CREAM))
        t_pop(c, '$200', x1 - 40, y1 + 110, font('anton', 120), GOLD, prog(t, v(56.9), v(57.3)), align='r')

@shot(v(57.8), 'blur', 0.5)
def s_patience(c, t):
    a, b = v(57.8), v(63.6)
    bg_dark(c)
    t_blur(c, 'LESSON #1', W / 2, 300, font('mono', 34), GOLD, prog(t, v(57.9), v(58.6)), track=12)
    u = prog(t, v(61.3), v(62.0))
    text_mask_plate(c, 'PATIENCE', W / 2, 520, 330, 'g_trading', t, a, b + 1, u, track=8)
    hero(c, ['IS THE REAL PROFIT'], W / 2, 800, 90, t, [v(62.1)], [CREAM])
    # ticking clock ring
    uu = prog(t, v(58.3), v(61.3))
    if uu > 0 and u < 1:
        al = 1 - u
        c.drawCircle(W / 2, 540, 150, SP(DIM, 3, al))
        ang = -math.pi / 2 + 2 * math.pi * math.floor(uu * 12) / 12
        c.drawLine(W / 2, 540, W / 2 + 120 * math.cos(ang), 540 + 120 * math.sin(ang), SP(GOLD, 6, al))
        c.drawCircle(W / 2, 540, 10, P(GOLD, al))

@shot(v(63.6), 'push', 0.5)
def s_farm(c, t):
    a, b = v(63.6), v(68.0)
    plate(c, 'g_farm', t, a, b, 1.02, 1.14, dx=200, dark=0.12)
    vignette(c, 0.6)
    stamp(c, 'AGE 14', 1500, 260, t, v(63.7), 100, 7)
    u = eo3(prog(t, v(65.1), v(66.3)))
    if t > v(65.0):
        f = font('anton', 220); s = f'{40 * u:,.0f} ACRES'
        text(c, s, 140, 900, f, CREAM); label(c, 'HIS OWN FARM', 150, 960, prog(t, v(66.2), v(66.8)), 30)

# ---------- CHAPTER 2: THE REJECTION ----------
@shot(v(68.0), 'dip', 0.8)
def s_reject(c, t):
    a, b = v(68.0), v(73.5)
    plate(c, 'g_rejection', t, a, b, 1.05, 1.22, dx=-150, dy=-40, dark=0.15)
    vignette(c, 0.6)
    sh = skia.GradientShader.MakeLinear([skia.Point(700, 0), skia.Point(1200, 0)], [hexc(INK, 0), hexc(INK, 0.82)])
    c.drawRect(R(700, 0, W - 700, H), skia.Paint(Shader=sh))
    label(c, 'HARVARD BUSINESS SCHOOL', 1380, 260, prog(t, v(68.95), v(69.6)), 32, align='c')
    stamp(c, 'REJECTED', 1380, 520, t, v(69.8), 150, -10)
    hero(c, ['THE REJECTION THAT', 'CHANGED EVERYTHING'], 1380, 830, 64, t, [v(71.1), v(71.7)], [CREAM, GOLD])
    chapter_tag(c, t, v(68.1), 2, 'THE REJECTION')

@shot(v(73.5), 'push', 0.5)
def s_columbia(c, t):
    a, b = v(73.5), v(76.55)
    plate(c, 'g_library', t, a, b, 1.03, 1.15, dy=60, dark=0.1)
    vignette(c, 0.6)
    t_rise(c, 'COLUMBIA', W / 2, 330, font('anton', 200), CREAM, prog(t, v(73.7), v(74.3)), track=10)
    label(c, 'NEW YORK  ·  1950', W / 2, 400, prog(t, v(74.3), v(74.9)), 30, align='c')
    t_blur(c, 'TO LEARN FROM ONE MAN', W / 2, 980, font('mono', 34), GOLD, prog(t, v(74.8), v(75.5)), track=6)

@shot(v(76.55), 'fade', 0.5)
def s_graham(c, t):
    a, b = v(76.55), v(80.0)
    bg_dark(c)
    dr = lerp(30, -30, prog(t, a, b))
    f = font('anton', 230)
    t_track(c, 'BENJAMIN', 860 + dr, 470, f, CREAM, prog(t, v(76.6), v(77.2)), 'l', 60, 8)
    t_track(c, 'GRAHAM', 860 + dr, 730, f, GOLD, prog(t, v(77.1), v(77.7)), 'l', 60, 8)
    cutout(c, 'cut_graham', 520 - dr * 1.5, H + 10, lerp(900, 940, prog(t, a, b)), alpha=ein(t, a, 0.7))
    grad_bottom(c, 0.75, 240)
    label(c, 'THE FATHER OF VALUE INVESTING', 870, 830, prog(t, v(78.1), v(78.8)), 30, align='c')

@shot(v(80.0), 'push', 0.5)
def s_share(c, t):
    a, b = v(80.0), v(83.6)
    plate(c, 'g_chalkboard', t, a, b, 1.08, 1.16, dark=0.62, blur=5)
    vignette(c, 0.7)
    f = font('anton', 150)
    u = prog(t, v(80.05), v(80.6))
    t_rise(c, 'A SHARE IS NOT PAPER', W / 2, 430, f, CREAM, u)
    us = prog(t, v(80.7), v(81.1))
    if us > 0:
        w = tw('PAPER', f); x1 = W / 2 + tw('A SHARE IS NOT PAPER', f) / 2; x0 = x1 - w
        c.drawLine(x0 - 10, 380, lerp(x0 - 10, x1 + 10, eo3(us)), 380, SP(GOLD, 14))
    hero(c, ["IT'S A PIECE OF", 'A BUSINESS'], W / 2, 720, 140, t, [v(81.75), v(82.0)], [CREAM, GOLD])

@shot(v(83.6), 'fade', 0.4)
def s_value(c, t):
    a, b = v(83.6), v(88.2)
    bg_dark(c)
    base = 880; bw = 260
    def bar(x, hgt, u, col, lab, val):
        hh = hgt * eo3(u)
        if u <= 0: return
        c.drawRect(R(x, base - hh, bw, hh), P(col))
        text(c, lab, x + bw / 2, base + 60, font('monob', 30), CREAM, clamp(u * 2), 'c')
        text(c, val, x + bw / 2, base - hh - 30, font('anton', 80), col, clamp(u * 2 - 0.5), 'c')
    bar(560, 560, prog(t, v(84.9), v(85.6)), CREAM, 'REAL VALUE', '$1.00')
    bar(1100, 330, prog(t, v(85.8), v(86.4)), GOLD, 'PRICE', '$0.60')
    c.drawLine(480, base, 1440, base, SP(DIM, 3, ein(t, a, 0.4)))
    um = prog(t, v(86.2), v(86.9))
    if um > 0:
        y0, y1 = base - 560, base - 330
        c.drawLine(1400, y0, 1400, lerp(y0, y1, eo3(um)), SP(GOLD, 4))
        c.drawLine(1380, y0, 1420, y0, SP(GOLD, 4)); c.drawLine(1380, y1, 1420, y1, SP(GOLD, 4))
        label(c, 'MARGIN OF SAFETY', 1440, (y0 + y1) / 2, um, 28)
    t_rise(c, 'BUY BELOW VALUE.', W / 2, 190, font('anton', 90), CREAM, prog(t, v(83.7), v(84.3)))
    t_rise(c, 'THEN WAIT.', W / 2, 1000, font('anton', 70), GOLD, prog(t, v(87.0), v(87.5)))

@shot(v(88.2), 'push', 0.5)
def s_rule(c, t):
    a, b = v(88.2), v(91.7)
    plate(c, 'g_chalkboard', t, a, b, 1.1, 1.2, dx=-100, dark=0.6, blur=3)
    cutout(c, 'cut_buffett_ku', lerp(1450, 1420, prog(t, a, b)), H + 30, 960, alpha=ein(t, a, 0.6) * 0.9)
    sh = skia.GradientShader.MakeLinear([skia.Point(700, 0), skia.Point(1250, 0)], [hexc(INK, 0.8), hexc(INK, 0)])
    c.drawRect(R(0, 0, 1250, H), skia.Paint(Shader=sh))
    hero(c, ['HE TOOK', 'THAT RULE...'], 520, 420, 140, t, [v(88.3), v(88.9)], [CREAM, CREAM])
    t_rise(c, 'AND NEVER LET GO.', 520, 760, font('anton', 100), GOLD, prog(t, v(89.95), v(90.5)))

# ---------- CHAPTER 3: THE ANGRY DEAL ----------
@shot(v(91.7), 'dip', 0.8)
def s_1962(c, t):
    a, b = v(91.7), v(96.8)
    plate(c, 'g_mill_ext', t, a, b, 1.02, 1.15, dx=-160, dark=0.2)
    vignette(c, 0.65)
    t_rise(c, '1962', W / 2, 560, font('serif', 240), CREAM, prog(t, v(91.8), v(92.6)), a=1 - prog(t, v(93.7), v(94.1)))
    hero(c, ['A DYING', 'TEXTILE MILL'], W / 2, 520, 160, t, [v(93.9), v(94.6)], [CREAM, GOLD])
    label(c, 'NEW BEDFORD, MASSACHUSETTS', W / 2, 960, prog(t, v(95.0), v(95.6)), 28, align='c')
    chapter_tag(c, t, v(91.9), 3, 'THE ANGRY DEAL')

@shot(v(96.8), 'zoom', 0.5)
def s_berk(c, t):
    a, b = v(96.8), v(100.5)
    bg_dark(c)
    u = prog(t, v(96.85), v(97.5))
    text_mask_plate(c, 'BERKSHIRE', W / 2, 360, 290, 'g_mill_int', t, a, b, u, track=6, dx=-300)
    text_mask_plate(c, 'HATHAWAY', W / 2, 660, 290, 'g_mill_int', t, a, b, prog(t, v(97.4), v(98.0)), track=6, dx=300)
    if t > v(99.3):
        uu = prog(t, v(99.35), v(99.7))
        t_pop(c, '$8 A SHARE', W / 2, 930, font('anton', 120), GOLD, uu)

@shot(v(100.5), 'push', 0.5)
def s_deal(c, t):
    a, b = v(100.5), v(107.5)
    u = eio2(prog(t, a, b)); z = lerp(1.06, 1.12, u)
    plate(c, 'g_boardroom', t, a, b, 1.06, 1.12, blur=10, dark=0.55)
    s0 = max(W / 2688, H / 1520) * z; ci = (1450, 760)
    X, Y = W / 2 + (ci[0] - 1344) * s0, H / 2 + (ci[1] - 760) * s0
    k = lerp(1.05, 1.12, u); im = IM('cut_boardroom')
    c.save(); c.translate(X + lerp(-25, 25, u), Y + 40); c.scale(s0 * k, s0 * k); c.translate(-(ci[0] - 340), -(ci[1] - 190))
    c.drawImage(im, 0, 0, SAMP, skia.Paint()); c.restore()
    vignette(c, 0.7)
    t_blur(c, 'THE MILL BOSS PROMISED', W / 2, 150, font('mono', 34), CREAM, prog(t, v(100.6), v(101.3)), track=6)
    f = font('anton', 150)
    u1 = prog(t, v(101.8), v(102.3))
    if u1 > 0:
        t_pop(c, '$11.50', W / 2, 330, f, CREAM, u1)
        us = prog(t, v(104.1), v(104.5))
        if us > 0:
            w = tw('$11.50', f); c.drawLine(W / 2 - w / 2 - 10, 280, lerp(W / 2 - w / 2 - 10, W / 2 + w / 2 + 10, eo3(us)), 280, SP(GOLD, 12))
    t_pop(c, '$11.375', W / 2, 520, font('anton', 110), GOLD, prog(t, v(104.6), v(105.0)))
    label(c, 'THE OFFER THAT CAME', W / 2, 590, prog(t, v(104.9), v(105.5)), 26, align='c')
    flash = 1 - prog(t, v(106.7), v(107.2))
    if flash < 1: c.drawRect(R(0, 0, W, H), P(GOLD, 0.22 * flash))

@shot(v(107.5), 'cut')
def s_anger(c, t):
    a, b = v(107.5), v(111.95)
    plate(c, 'g_mill_int', t, a, b, 1.2, 1.08, dark=0.55)
    vignette(c, 0.75)
    t_blur(c, 'IN ANGER...', W / 2, 260, font('mono', 40), GOLD, prog(t, v(107.55), v(108.2)), track=10)
    hero(c, ['HE BOUGHT THE', 'WHOLE COMPANY'], W / 2, 500, 160, t, [v(108.2), v(108.9)], [CREAM, GOLD])
    t_rise(c, '...AND FIRED THE BOSS', W / 2, 880, font('anton', 100), CREAM, prog(t, v(110.25), v(110.8)))
    stamp(c, 'FIRED', 1560, 900, t, v(110.95), 90, 10)

@shot(v(111.95), 'fade', 0.5)
def s_mistake(c, t):
    a, b = v(111.95), v(119.0)
    plate(c, 'g_mill_abandoned', t, a, b, 1.02, 1.12, dx=150, dark=0.55, blur=2)
    cutout(c, 'cut_buffett_ku', lerp(330, 360, prog(t, a, b)), H + 30, 860, alpha=ein(t, a, 0.8) * 0.85, flip=True)
    vignette(c, 0.7)
    f = font('serifi', 86)
    t_blur(c, '"The dumbest stock', 1180, 380, f, CREAM, prog(t, v(112.5), v(113.2)))
    t_blur(c, 'I ever bought."', 1180, 490, f, CREAM, prog(t, v(113.0), v(113.7)))
    t_blur(c, '— WARREN BUFFETT, ON BERKSHIRE', 1180, 570, font('mono', 26), GOLD, prog(t, v(113.6), v(114.2)), track=3)
    t_rise(c, 'HIS MOST EXPENSIVE MISTAKE', 1180, 760, font('anton', 84), GOLD, prog(t, v(114.85), v(115.5)))
    u = prog(t, v(116.5), v(118.4))
    if u > 0:   # declining textiles line
        path = skia.Path(); path.moveTo(820, 840)
        for k in range(1, 31):
            q = k / 30 * u; path.lineTo(820 + 720 * q, 840 + 130 * q ** 1.4 + math.sin(q * 30) * 8)
        c.drawPath(path, SP(CREAM, 5))
        label(c, 'TEXTILES: DYING', 1560, 990, prog(t, v(117.4), v(118.0)), 26, align='r')

@shot(v(119.0), 'zoom', 0.5)
def s_engine(c, t):
    a, b = v(119.0), v(125.85)
    bg_dark(c)
    rot = (t - a) * 0.6
    u = ein(t, v(121.6), 0.8, eback)
    if u > 0:
        c.save(); c.translate(W / 2, 600); c.scale(u, u); c.translate(-W / 2, -600)
        c.drawPath(gear_path(W / 2 - 150, 600, 190, 12, 0.16, rot), P(GOLD))
        c.drawPath(gear_path(W / 2 + 185, 470, 120, 8, 0.22, -rot * 1.55 + 0.2), P(CREAM, 0.9))
        c.drawPath(gear_path(W / 2 + 175, 760, 95, 7, 0.24, -rot * 2.0), P(DIM, 0.9))
        text(c, '$', W / 2 - 150, 600 + capH(font('anton', 130)) / 2, font('anton', 130), INK, align='c')
        c.restore()
    hero(c, ['THIS IS WHERE', 'THE REAL GAME BEGAN'], W / 2, 520, 140, t, [v(119.05), v(119.6)], [CREAM, GOLD]) \
        if t < v(121.4) else None
    if t >= v(121.4):
        t_rise(c, 'FROM TEXTILE MILL...', W / 2, 200, font('anton', 90), CREAM, prog(t, v(122.2), v(122.8)))
        t_rise(c, '...TO A MONEY ENGINE', W / 2, 1000, font('anton', 100), GOLD, prog(t, v(124.4), v(125.0)))

@shot(v(125.85), 'push', 0.5)
def s_insurance(c, t):
    a, b = v(125.85), v(130.0)
    plate(c, 'g_insurance', t, a, b, 1.06, 1.16, dx=-120, dark=0.62, blur=3)
    vignette(c, 0.7)
    def box(x, y, w, h, s, u, col=CREAM):
        if u <= 0: return
        k = eback(u); c.save(); c.translate(x + w / 2, y + h / 2); c.scale(k, k)
        c.drawRect(R(-w / 2, -h / 2, w, h), P(col)); text(c, s, 0, capH(font('anton', 54)) / 2, font('anton', 54), INK, align='c')
        c.restore()
    box(160, 440, 460, 170, 'INSURANCE', prog(t, v(126.1), v(126.6)), GOLD)
    arrow(c, 640, 525, 1040, 525, prog(t, v(127.65), v(128.3)))
    t_blur(c, 'ITS CASH  ("FLOAT")', 840, 490, font('monob', 28), CREAM, prog(t, v(127.8), v(128.4)))
    for i, y in enumerate([250, 440, 630]):
        box(1080, y, 520, 160, 'BUSINESS', prog(t, v(129.0) + i * 0.15, v(129.45) + i * 0.15))
    t_rise(c, 'BUY. REINVEST. REPEAT.', W / 2, 960, font('anton', 80), GOLD, prog(t, v(128.6), v(129.2)))

@shot(v(130.0), 'fade', 0.4)
def s_1985(c, t):
    a, b = v(130.0), v(132.55)
    plate(c, 'g_mill_abandoned', t, a, b, 1.1, 1.2, dx=-150, dark=0.2)
    vignette(c, 0.65)
    t_rise(c, '1985', 480, 520, font('serif', 200), CREAM, prog(t, v(130.05), v(130.7)))
    stamp(c, 'MILL CLOSED', 520, 760, t, v(131.3), 80, -6)

@shot(v(132.55), 'push', 0.5)
def s_rise(c, t):
    a, b = v(132.55), v(137.4)
    plate(c, 'g_trading', t, a, b, 1.04, 1.16, dx=100, dark=0.6, blur=4)
    vignette(c, 0.7)
    u = prog(t, v(132.9), v(136.6))
    path = skia.Path(); path.moveTo(200, 900); N = 60
    for k in range(1, N + 1):
        q = k / N * u; path.lineTo(200 + 1500 * q, 900 - 640 * q ** 2.6 + math.sin(q * 40) * 10 * (1 - q))
    c.drawPath(path, SP(GOLD, 8))
    if u > 0:
        q = u; c.drawCircle(200 + 1500 * q, 900 - 640 * q ** 2.6, 14, P(CREAM))
    t_rise(c, 'BERKSHIRE HATHAWAY', 200, 200, font('anton', 110), CREAM, prog(t, v(132.95), v(133.5)), align='l')
    label(c, "ON ITS WAY TO THE WORLD'S BIGGEST", 205, 270, prog(t, v(134.2), v(134.8)), 28)

# ---------- CHAPTER 4: THE BORING GENIUS ----------
@shot(v(137.4), 'dip', 0.8)
def s_boring(c, t):
    a, b = v(137.4), v(141.1)
    bg_dark(c)
    dr = lerp(-25, 25, prog(t, a, b))
    t_track(c, 'BORING', W / 2 + dr, 640, font('anton', 430), CREAM, prog(t, v(138.4), v(138.9)), tr0=80, tr1=16, a=0.95)
    cutout(c, 'cut_buffett_ku', W / 2 - dr * 1.6, H + 30, 980, alpha=ein(t, a, 0.6))
    grad_bottom(c, 0.7, 300)
    t_rise(c, '= HIS SUPERPOWER', W / 2, 1010, font('anton', 90), GOLD, prog(t, v(139.5), v(140.1)))
    chapter_tag(c, t, v(137.5), 4, 'THE BORING GENIUS')

@shot(v(141.1), 'push', 0.5)
def s_rules(c, t):
    a, b = v(141.1), v(147.4)
    im = IM('bg_cream'); c.save(); k = lerp(1.0, 1.05, prog(t, a, b)); c.translate(W / 2, H / 2); c.scale(k, k)
    c.drawImage(im, -W / 2, -H / 2, SAMP, skia.Paint()); c.restore()
    text(c, "BUFFETT'S RULES", 200, 230, font('anton', 90), INK, ein(t, a, 0.4))
    c.drawLine(200, 270, lerp(200, 1720, ein(t, a + 0.1, 0.6)), 270, SP(INK, 4))
    f = font('monob', 46)
    rules = [('1. NEVER INVEST IN WHAT YOU', 'DON\'T UNDERSTAND.', v(141.15)), ('2. BUY GREAT COMPANIES.', '', v(144.55)),
             ('3. HOLD THEM FOR YEARS.', '', v(145.9))]
    y = 400
    for l1, l2, ta in rules:
        t_type(c, l1, 200, y, f, INK, t, ta, cps=34, caret=False)
        if l2: t_type(c, l2, 262, y + 64, f, INK, t, ta + len(l1) / 34, cps=34, caret=False)
        y += 200 if l2 else 140
    hbox(c, 180, 720, 760, 90, prog(t, v(146.7), v(147.3)), GOLD, 6)

@shot(v(147.4), 'push', 0.5)
def s_coke(c, t):
    a, b = v(147.4), v(153.2)
    plate(c, 'g_bottles', t, a, b, 1.05, 1.18, dx=-200, dark=0.35)
    vignette(c, 0.7)
    t_rise(c, '1988', 160, 330, font('serif', 170), CREAM, prog(t, v(147.45), v(148.1)), align='l')
    t_rise(c, 'COCA-COLA', 160, 520, font('anton', 170), GOLD, prog(t, v(148.95), v(149.5)), align='l')
    if t > v(150.8):
        u = eo3(prog(t, v(150.85), v(152.6)))
        yr = int(lerp(1988, 2026, u))
        text(c, f'HELD: 1988 → {yr}', 165, 680, font('anton', 80), CREAM)
        label(c, 'NEVER SOLD', 170, 760, prog(t, v(152.0), v(152.6)), 30)

@shot(v(153.2), 'fade', 0.5)
def s_house(c, t):
    a, b = v(153.2), v(161.05)
    plate(c, 'g_house', t, a, b, 1.03, 1.15, dx=120, dy=-30, dark=0.15)
    vignette(c, 0.6)
    a1 = 1 - prog(t, v(154.3), v(154.6))
    t_rise(c, 'AND HIS OWN LIFE?', W / 2, 560, font('anton', 150), CREAM, prog(t, v(153.25), v(153.8)), a=a1)
    pin_label(c, 'OMAHA', 900, 520, 700, 300, prog(t, v(154.5), v(155.2)), 30, 'r')
    if t > v(156.5):
        t_pop(c, '$31,500', 1480, 330, font('anton', 150), GOLD, prog(t, v(156.55), v(157.0)))
        label(c, 'BOUGHT IN 1958', 1480, 410, prog(t, v(157.6), v(158.2)), 28, align='c')
    t_rise(c, 'LIVED HERE FOR DECADES', W / 2, 980, font('anton', 90), CREAM, prog(t, v(159.75), v(160.3)))

@shot(v(161.05), 'push', 0.5)
def s_salary(c, t):
    a, b = v(161.05), v(165.55)
    bg_dark(c)
    cx, cy = W / 2, 520
    u = ein(t, a, 0.6, eback)
    c.save(); c.translate(cx, cy); c.rotate(-3); c.scale(u, u)
    c.drawRect(R(-520, -250, 1040, 500), P(CREAM))
    c.drawRect(R(-520, -250, 1040, 90), P(GOLD))
    text(c, 'BERKSHIRE HATHAWAY  ·  PAYROLL', -490, -190, font('monob', 32), INK)
    text(c, 'NAME:  W. E. BUFFETT', -470, -90, font('monob', 34), INK)
    text(c, 'ROLE:  CHAIRMAN & CEO', -470, -40, font('monob', 34), INK)
    if t > v(163.3):
        uu = eo3(prog(t, v(163.35), v(164.6)))
        text(c, f'${100000 * uu:,.0f}', 0, 130, font('anton', 170), INK, align='c')
        text(c, 'PER YEAR', 0, 205, font('monob', 32), INK, clamp(uu * 2 - 1), 'c')
    c.restore()
    t_blur(c, 'THE CEO SALARY', W / 2, 960, font('mono', 34), GOLD, prog(t, v(161.6), v(162.3)), track=10)

@shot(v(165.55), 'push', 0.5)
def s_breakfast(c, t):
    a, b = v(165.55), v(170.0)
    plate(c, 'g_breakfast', t, a, b, 1.05, 1.2, dx=-100, dy=20, dark=0.25)
    vignette(c, 0.6)
    t_rise(c, 'A BILLIONAIRE...', 150, 260, font('anton', 120), CREAM, prog(t, v(165.6), v(166.2)), align='l')
    label(c, 'BREAKFAST:', 160, 760, prog(t, v(167.45), v(168.0)), 34)
    t_pop(c, "McDONALD'S", 160, 900, font('anton', 170), GOLD, prog(t, v(168.85), v(169.25)), align='l')

# ---------- CHAPTER 5: GIVING IT ALL AWAY ----------
def pie(c, cx, cy, r, frac, col_a=GOLD, col_b=DIM, start=-90):
    rect = R(cx - r, cy - r, 2 * r, 2 * r)
    c.drawCircle(cx, cy, r, P(col_b, 0.5))
    path = skia.Path(); path.moveTo(cx, cy); path.arcTo(rect, start, 360 * frac, False); path.close()
    c.drawPath(path, P(col_a))

@shot(v(170.0), 'dip', 0.9)
def s_2006(c, t):
    a, b = v(170.0), v(176.9)
    plate(c, 'g_foundation', t, a, b, 1.04, 1.15, dy=50, dark=0.45)
    vignette(c, 0.65)
    t_rise(c, '2006', 140, 330, font('serif', 190), CREAM, prog(t, v(170.3), v(170.9)), align='l')
    t_rise(c, 'HE SHOCKED THE WORLD', 140, 470, font('anton', 100), CREAM, prog(t, v(171.4), v(172.0)), align='l')
    u = eo3(prog(t, v(174.9), v(176.4)))
    if t > v(173.5):
        a_ = ein(t, v(173.5), 0.5)
        c.save(); c.translate(1450, 560); c.scale(a_, a_); c.translate(-1450, -560)
        pie(c, 1450, 560, 260, 1 - 0.85 * u, CREAM, GOLD); c.restore()
        label(c, 'GIVING IT AWAY', 1450, 880, prog(t, v(175.4), v(176.0)), 30, align='c')
    chapter_tag(c, t, v(170.2), 5, 'GIVING IT ALL AWAY')

@shot(v(176.9), 'push', 0.5)
def s_pledge(c, t):
    a, b = v(176.9), v(185.4)
    bg_dark(c)
    t_rise(c, '2010', W / 2, 200, font('serif', 120), CREAM, prog(t, v(177.1), v(177.7)))
    label(c, 'WARREN BUFFETT  ×  BILL GATES', W / 2, 280, prog(t, v(178.2), v(178.9)), 30, align='c')
    t_rise(c, 'THE GIVING PLEDGE', W / 2, 470, font('anton', 170), GOLD, prog(t, v(180.1), v(180.7)))
    if t > v(181.6):
        u = eo3(prog(t, v(182.6), v(184.0)))
        cx, cy = 760, 790
        pie(c, cx, cy, 190 * ein(t, v(181.6), 0.5), 0.99 * u, GOLD, DIM)
        text(c, f'{99 * u:,.0f}%', 1080, 860, font('anton', 230), GOLD)
        label(c, 'OF HIS WEALTH. PROMISED AWAY.', 1090, 920, prog(t, v(184.0), v(184.6)), 26)

@shot(v(185.4), 'fade', 0.5)
def s_2034(c, t):
    a, b = v(185.4), v(193.05)
    plate(c, 'g_will', t, a, b, 1.15, 1.25, dx=-120, dark=0.7, blur=5)
    vignette(c, 0.7)
    t_rise(c, 'AFTER HIS DEATH...', W / 2, 200, font('anton', 100), CREAM, prog(t, v(185.5), v(186.1)))
    x0, x1, y = 300, 1620, 420
    u = ein(t, v(187.6), 0.6)
    c.drawLine(x0, y, lerp(x0, x1, u), y, SP(DIM, 4))
    for i in range(9):
        x = lerp(x0, x1, i / 8)
        if u * 8 >= i - 0.01:
            c.drawLine(x, y - 14, x, y + 14, SP(DIM, 3))
            if i in (0, 8): text(c, str(2026 + i), x, y + 70, font('anton', 54), CREAM, align='c')
    uf = eo3(prog(t, v(189.0), v(190.6)))
    c.drawLine(x0, y, lerp(x0, x1, uf), y, SP(GOLD, 8))
    if uf > 0: c.drawCircle(lerp(x0, x1, uf), y, 14, P(GOLD))
    names = ['SUSAN THOMPSON\nBUFFETT FOUNDATION', 'SHERWOOD\nFOUNDATION', 'HOWARD G. BUFFETT\nFOUNDATION', 'NOVO\nFOUNDATION']
    for i, nm in enumerate(names):
        ta = v(190.75) + i * 0.22; uu = prog(t, ta, ta + 0.45)
        if uu <= 0: continue
        x = 190 + i * 400; yy = 620 + (1 - eo5(uu)) * 80
        c.drawRect(R(x, yy, 360, 220), P(CREAM, clamp(uu * 2)))
        c.drawRect(R(x, yy, 360, 14), P(GOLD, clamp(uu * 2)))
        for j, ln in enumerate(nm.split('\n')):
            text(c, ln, x + 180, yy + 100 + j * 50, font('anton', 38), INK, clamp(uu * 2), 'c')
    t_blur(c, 'FOUR FAMILY FOUNDATIONS', W / 2, 960, font('mono', 32), GOLD, prog(t, v(191.0), v(191.8)), track=8)

@shot(v(193.05), 'push', 0.5)
def s_kids(c, t):
    a, b = v(193.05), v(199.15)
    plate(c, 'g_charity', t, a, b, 1.05, 1.15, dx=100, dark=0.62, blur=4)
    vignette(c, 0.7)
    for i in range(3):
        uu = ein(t, v(193.4) + i * 0.15, 0.5, eback)
        if uu > 0:
            c.save(); x = 640 + i * 320; c.translate(x, 600); c.scale(uu, uu); person_icon(c, 0, 0, 300); c.restore()
    t_rise(c, 'HIS 3 CHILDREN', W / 2, 200, font('anton', 110), CREAM, prog(t, v(193.1), v(193.7)))
    stamp(c, "CAN'T KEEP IT", W / 2, 720, t, v(194.7), 90, -5)
    t_rise(c, 'THEY ONLY DECIDE WHERE IT GOES', W / 2, 960, font('anton', 84), GOLD, prog(t, v(196.5), v(197.1)))

@shot(v(199.15), 'fade', 0.6)
def s_quote(c, t):
    a, b = v(199.15), v(207.2)
    bg_dark(c)
    cutout(c, 'cut_buffett_usa', lerp(1540, 1510, prog(t, a, b)), H + 10, 820, alpha=ein(t, a, 0.8) * 0.75, shadow=0.5)
    sh = skia.GradientShader.MakeLinear([skia.Point(900, 0), skia.Point(1400, 0)], [hexc(INK, 0.9), hexc(INK, 0)])
    c.drawRect(R(0, 0, 1400, H), skia.Paint(Shader=sh))
    text(c, '“', 110, 330, font('serif', 300), GOLD, ein(t, a + 0.1, 0.5))
    f = font('serifi', 74)
    lines = [('Leave your children enough', v(200.7)), ('so they can do anything,', v(202.0)),
             ('but not so much', v(203.9)), ('that they can do nothing.', v(205.0))]
    for i, (s, ta) in enumerate(lines):
        t_blur(c, s, 200, 400 + i * 105, f, CREAM if i < 2 else GOLD, prog(t, ta, ta + 0.7), align='l')
    t_blur(c, '— WARREN BUFFETT', 205, 880, font('monob', 32), DIM, prog(t, v(206.0), v(206.7)), track=6, align='l')

# ---------- OUTRO ----------
@shot(v(207.2), 'dip', 0.7)
def s_recap1(c, t):
    a, b = v(207.2), v(209.25)
    plate(c, 'g_paperboy', t, a, b, 1.08, 1.16, dx=-80, dark=0.3)
    vignette(c, 0.6); label(c, 'A PAPERBOY', W / 2, 960, prog(t, v(207.4), v(207.9)), 40, align='c')

@shot(v(209.25), 'push', 0.4)
def s_recap2(c, t):
    a, b = v(209.25), v(210.4)
    plate(c, 'g_rejection', t, a, b, 1.12, 1.2, dx=80, dark=0.3)
    vignette(c, 0.6); label(c, 'A REJECTION', W / 2, 960, prog(t, v(209.35), v(209.8)), 40, align='c')

@shot(v(210.4), 'push', 0.4)
def s_recap3(c, t):
    a, b = v(210.4), v(212.1)
    plate(c, 'g_boardroom', t, a, b, 1.08, 1.16, dx=-80, dark=0.3)
    vignette(c, 0.6); label(c, 'ONE ANGRY DECISION', W / 2, 960, prog(t, v(210.5), v(211.0)), 40, align='c')

@shot(v(212.1), 'zoom', 0.5)
def s_recap4(c, t):
    a, b = v(212.1), v(214.5)
    bg_dark(c)
    u = eo3(prog(t, v(212.2), v(213.4)))
    text(c, f'{96 * u:,.0f}', W / 2, 600, font('anton', 360), GOLD, align='c')
    t_rise(c, 'YEARS OF PATIENCE', W / 2, 760, font('anton', 110), CREAM, prog(t, v(213.4), v(214.0)))

@shot(v(214.5), 'fade', 0.6)
def s_habit(c, t):
    a, b = v(214.5), v(219.6)
    plate(c, 'g_skyline', t, a, b, 1.04, 1.14, dx=120, dark=0.5)
    vignette(c, 0.65)
    hero(c, ["GETTING RICH ISN'T", "ONE DAY'S WORK"], W / 2, 420, 130, t, [v(215.2), v(216.4)], [CREAM, CREAM])
    t_pop(c, "IT'S A HABIT.", W / 2, 800, font('anton', 190), GOLD, prog(t, v(218.35), v(218.8)))

@shot(v(219.6), 'fade', 0.6)
def s_mindset(c, t):
    a, b = v(219.6), v(226.3)
    bg_dark(c, z=lerp(1.0, 1.05, prog(t, a, b)))
    cutout(c, 'cut_buffett_ku', lerp(1480, 1430, prog(t, a, b)), H + 30, lerp(1000, 1060, prog(t, a, b)), alpha=ein(t, a, 0.8))
    sh = skia.GradientShader.MakeLinear([skia.Point(800, 0), skia.Point(1300, 0)], [hexc(INK, 0.85), hexc(INK, 0)])
    c.drawRect(R(0, 0, 1300, H), skia.Paint(Shader=sh))
    hero(c, ['HIS BIGGEST', 'INVESTMENT', "WASN'T MONEY."], 560, 380, 120, t, [v(220.5), v(221.1), v(221.75)],
         [CREAM, CREAM, CREAM])
    t_rise(c, 'IT WAS A MINDSET.', 560, 800, font('anton', 110), GOLD, prog(t, v(223.3), v(223.9)))

@shot(v(226.3), 'dip', 0.6)
def s_end(c, t):
    a = v(226.3)
    bg_dark(c)
    u = ein(t, a + 0.1, 0.8)
    f = font('cin', 190)
    t_track(c, 'ATLAS', W / 2, 520, f, CREAM, u, tr0=80, tr1=30)
    c.drawLine(W / 2 - 330 * eo5(prog(t, a + 0.4, a + 1.2)), 580, W / 2 + 330 * eo5(prog(t, a + 0.4, a + 1.2)), 580, SP(GOLD, 3))
    t_blur(c, 'REAL STORIES. REAL MONEY.', W / 2, 650, font('mono', 32), GOLD, prog(t, a + 0.6, a + 1.3), track=10)
    # subscribe button
    ub = ein(t, v(227.9), 0.5, eback)
    if ub > 0:
        press = 1 - 0.08 * math.sin(math.pi * prog(t, v(228.9), v(229.25)))
        done = t > v(229.1)
        c.save(); c.translate(W / 2, 800); c.scale(ub * press, ub * press)
        c.drawRRect(skia.RRect.MakeRectXY(R(-230, -52, 460, 104), 52, 52), P(DIM if done else GOLD))
        text(c, 'SUBSCRIBED' if done else 'SUBSCRIBE', 0, 20, font('anton', 56), INK if not done else CREAM, align='c', track=3)
        c.restore()
    fo = prog(t, END - 0.9, END)
    if fo > 0: c.drawRect(R(0, 0, W, H), P('#000000', fo))

SHOTS.sort(key=lambda s: s[0])
STARTS = [s[0] for s in SHOTS]

# ---------------- post ----------------
_gr = []
def post(c, t):
    if not _gr: _gr.extend(IM(f'grain{i}') for i in range(8))
    c.drawImageRect(_gr[int(t * 24) % 8], R(0, 0, W, H), SAMP, skia.Paint())
    fl = 0.018 * math.sin(t * 37.0) * math.sin(t * 11.3)
    if fl > 0: c.drawRect(R(0, 0, W, H), P(CREAM, fl))

def shot_index(t):
    i = 0
    for k, s in enumerate(STARTS):
        if t >= s: i = k
    return i

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='edit.mp4'); ap.add_argument('--fps', type=int, default=60)
    ap.add_argument('--scale', type=float, default=2); ap.add_argument('--start', type=float, default=0)
    ap.add_argument('--end', type=float, default=END); ap.add_argument('--stills', default='')
    ap.add_argument('--crf', type=int, default=17); ap.add_argument('--preset', default='medium')
    a = ap.parse_args()
    S = a.scale; OW, OH = int(W * S), int(H * S)
    surf = skia.Surface(OW, OH); c = surf.getCanvas()
    sA = skia.Surface(OW, OH); sB = skia.Surface(OW, OH)

    def draw_shot(cc, i, t):
        cc.save(); cc.clipRect(R(0, 0, W, H)); SHOTS[i][1](cc, t); cc.restore()

    def offscreen(sf, i, t):
        cc = sf.getCanvas(); cc.clear(hexc('#000000')); cc.save(); cc.scale(S, S); draw_shot(cc, i, t); cc.restore()
        return sf.makeImageSnapshot()

    def blit(img, dx=0.0, dy=0.0, sc=1.0, bx=0.0, by=0.0, alpha=1.0):
        p = skia.Paint(); p.setAlphaf(clamp(alpha))
        if bx > 0.5 or by > 0.5: p.setImageFilter(skia.ImageFilters.Blur(max(bx, 0.01), max(by, 0.01)))
        c.save(); c.translate(OW / 2 + dx, OH / 2 + dy); c.scale(sc, sc); c.translate(-OW / 2, -OH / 2)
        c.drawImage(img, 0, 0, SAMP, p); c.restore()

    def render(t):
        c.clear(hexc('#000000'))
        i = shot_index(t)
        # active transition: incoming shot j starts at s with duration d, window [s - d/2, s + d/2]
        tr = None
        for j in (i, i + 1):
            if 0 < j < len(SHOTS):
                s0, _, kind, d = SHOTS[j]
                if kind != 'cut' and s0 - d / 2 <= t < s0 + d / 2: tr = (j, s0, kind, d)
        if tr is None:
            c.save(); c.scale(S, S); draw_shot(c, i, t); post(c, t); c.restore()
            return surf.makeImageSnapshot().toarray()
        j, s0, kind, d = tr
        p = (t - (s0 - d / 2)) / d
        A_ = offscreen(sA, j - 1, t); B_ = offscreen(sB, j, t)
        if kind == 'fade':
            blit(A_); blit(B_, alpha=eio2(p))
        elif kind == 'blur':
            bl = 22 * S * math.sin(math.pi * p)
            blit(A_, bx=bl, by=bl, alpha=1.0); blit(B_, bx=bl, by=bl, alpha=eio3(p))
        elif kind == 'dip':
            if p < 0.5: blit(A_, alpha=1 - eio2(p * 2))
            else: blit(B_, alpha=eio2(p * 2 - 1))
        elif kind == 'push':
            e = eio3(p); vel = 2.2 * math.sin(math.pi * p)
            blit(A_, dx=-OW * e, bx=vel * 12 * S); blit(B_, dx=OW * (1 - e), bx=vel * 12 * S)
        elif kind == 'zoom':
            q = p * 2 if p < 0.5 else p * 2 - 1; bl = 24 * S
            if p < 0.5: blit(A_, sc=1 + 0.35 * ei3(q), bx=bl * q, by=bl * q)
            else: blit(B_, sc=1 + 0.2 * (1 - eo3(q)), bx=bl * (1 - q), by=bl * (1 - q))
        c.save(); c.scale(S, S); post(c, t); c.restore()
        return surf.makeImageSnapshot().toarray()

    if a.stills:
        od = os.path.join(HERE, 'stills'); os.makedirs(od, exist_ok=True)
        for s in a.stills.split(','):
            t = float(s)
            skia.Image.fromarray(render(t), colorType=skia.kBGRA_8888_ColorType).save(os.path.join(od, f'{t:07.2f}.jpg'), skia.kJPEG, 88)
        return
    n0, n1 = int(round(a.start * a.fps)), int(round(min(a.end, END) * a.fps))
    cmd = ['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', f'{OW}x{OH}', '-r', str(a.fps), '-i', '-',
           '-c:v', 'libx264', '-preset', a.preset, '-crf', str(a.crf), '-pix_fmt', 'yuv420p', '-x264-params', 'threads=2', a.out]
    pr = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for n in range(n0, n1):
        pr.stdin.write(render(n / a.fps).tobytes())
    pr.stdin.close(); pr.wait()

if __name__ == '__main__':
    main()
