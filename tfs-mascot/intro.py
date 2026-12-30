"""TFS mascot intro reel, 9:16, 7 s. Composites the frames from `mascot.py intro` with soft type and the original logo.
python3 intro.py FRAMES OUT.mp4 [--scale 2 --fps 60] [--audio mix.wav]    |    python3 intro.py FRAMES OUT.png --stills 0.6,2.4,4.9,6.5
pip install opencv-python-headless pillow numpy"""
import sys, os, math, argparse, subprocess
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
ap = argparse.ArgumentParser(); ap.add_argument('frames'); ap.add_argument('out'); ap.add_argument('--scale', type=float, default=2); ap.add_argument('--fps', type=int, default=60)
ap.add_argument('--stills'); ap.add_argument('--audio'); A = ap.parse_args()
HERE = os.path.dirname(os.path.abspath(__file__)); FD = os.path.join(HERE, '../tfs-promo/film/fonts/')
K = A.scale; W, H = int(1080*K), int(1920*K); END = 7.0; SRC = 30
def ez(x): x = min(max(x, 0), 1); return x*x*(3-2*x)
def out3(x): x = min(max(x, 0), 1); return 1-(1-x)**3
hx = lambda c: np.array([int(c[i:i+2], 16) for i in (1, 3, 5)], np.float32)
CREAM = hx('#F2EDE4')
# ---- background: brand navy with a warm spotlight, dithered against banding ----
y, x = np.mgrid[0:H, 0:W].astype(np.float32); x /= W; y /= H
d = np.clip(np.hypot((x-.5)*W/H, y-.5)/.60, 0, 1)[..., None]; d = d*d*(3-2*d)
BG = hx('#3E7399')*(1-d) + hx('#0F2230')*d
half = .05 + .52*np.clip(y+.05, 0, None); e = np.clip((half - np.abs(x-.5))/(.10+.16*y), 0, 1); e = e*e*(3-2*e)
BEAM = (e*(1-.75*np.clip(y, 0, 1)))[..., None] * hx('#FFE3B0') * .20
NOISE = np.random.default_rng(3).uniform(-.9, .9, (H, W, 1)).astype(np.float32); del x, y, d, e, half
# ---- logo card: the original file, untouched, only scaled ----
lg = Image.open(os.path.join(HERE, '../tfs-promo/film/logo.png')).convert('RGB'); lw = W; lg = lg.resize((lw, round(lg.height*lw/lg.width)), Image.LANCZOS)
LOGO = np.zeros((H, W, 3), np.float32); LOGO[(H-lg.height)//2:(H-lg.height)//2+lg.height] = np.asarray(lg, np.float32)
# ---- mascot frames: optical-flow in-betweens from 30 fps ----
_c = {}
def load(i):
    i = min(max(i, 0), 161)
    if i not in _c:
        if len(_c) > 4: _c.pop(min(_c))
        im = np.asarray(Image.open(f'{A.frames}/{i:04d}.png').convert('RGBA'), np.float32)/255; im = np.dstack([im[..., :3]*im[..., 3:], im[..., 3]]); _c[i] = im
    return _c[i]
_f = {}
def flow(i):
    if i not in _f:
        _f.clear(); g = lambda q: cv2.resize(((q[..., :3].mean(-1)*.75 + q[..., 3]*.25)*255).astype(np.uint8), None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA)
        a, b = g(load(i)), g(load(i+1)); D = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        up = lambda f: cv2.GaussianBlur(cv2.resize(f, None, fx=2, fy=2)*2, (0, 0), 3); _f[i] = up(D.calc(a, b, None)), up(D.calc(b, a, None))
    return _f[i]
def mascot(t):
    u = t*SRC; i = int(u + 1e-6); f = u - i
    if f < 1e-3 or i >= 161: return load(i)
    a, b = load(i), load(i+1); fa, fb = flow(i); h, w = a.shape[:2]; X, Y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    wa = cv2.remap(a, X - f*fa[..., 0], Y - f*fa[..., 1], cv2.INTER_CUBIC); wb = cv2.remap(b, X - (1-f)*fb[..., 0], Y - (1-f)*fb[..., 1], cv2.INTER_CUBIC)
    return np.clip(wa*(1-f) + wb*f, 0, 1)
SZ = 1180*K                                   # mascot tile size
def travel(t):                                # vertical centre in 1080x1920 units
    y = 985 + 1500*(1-out3((t-.15)/1.35))**1.15 - 14*math.sin(math.pi*min(max((t-1.5)/1.2, 0), 1))
    return y + 26*ez((t-4.1)/.35) - 1900*max(0, (t-4.52)/.75)**2.1
def put_mascot(C, t):
    m = mascot(min(t, 161/SRC)); s = SZ/m.shape[1]; cx, cy = W/2 - 6*K, travel(t)*K; blur = abs(travel(t+.008)-travel(t-.008))*K*.45
    M = np.float32([[s, 0, cx-SZ/2], [0, s, cy-SZ/2]]); y0, y1 = int(max(0, cy-SZ/2-blur)), int(min(H, cy+SZ/2+blur))
    if y1 <= y0: return
    M[1, 2] -= y0; L = cv2.warpAffine(m, M, (W, y1-y0), flags=cv2.INTER_CUBIC, borderValue=0)
    if blur > 3: k = int(blur) | 1; L = cv2.blur(L, (1, k))
    L = np.clip(L, 0, 1); C[y0:y1] = C[y0:y1]*(1-L[..., 3:]) + L[..., :3]*255
# ---- type: letters drift in softly out of a blur ----
def ft(n, s): return ImageFont.truetype(FD+n, int(s*K))
LINES = [('Meet', 'InterTight-SemiBold.ttf', 76, 285, 1.75), ('Octo', 'PlayfairDisplay-Italic.ttf', 270, 455, 1.95), ('the new star of', 'InterTight-SemiBold.ttf', 70, 1530, 2.1), ('The Filmy Space', 'InterTight-SemiBold.ttf', 70, 1620, 2.35)]
GL = []
for s, fn, sz, yy, t0 in LINES:
    f = ft(fn, sz); w = f.getlength(s); pad = int(40*K); x0 = W/2 - w/2; asc = f.getbbox(s, anchor='ls')
    for i, ch in enumerate(s):
        if ch == ' ': continue
        gx = f.getlength(s[:i+1]) - f.getlength(ch); bb = f.getbbox(ch, anchor='ls'); gw, gh = int(bb[2]-bb[0])+2*pad, int(sz*K*1.5)+2*pad; im = Image.new('L', (gw, gh), 0)
        base = pad + int(sz*K*1.05); ImageDraw.Draw(im).text((pad-bb[0], base), ch, font=f, fill=255, anchor='ls'); GL.append((np.asarray(im, np.float32)/255, x0+gx+bb[0]-pad, yy*K + sz*K*.35 - base, t0 + i*.035))
def put_type(C, t):
    o = 1 - ez((t-4.15)/.4)
    if t < 1.7 or o <= 0: return
    for g, gx, gy, t0 in GL:
        u = out3((t-t0)/.75)
        if u <= 0: continue
        b = (1-u)*16*K + (1-o)*10*K; q = cv2.GaussianBlur(g, (0, 0), b) if b > .4 else g
        M = np.float32([[1, 0, gx-int(gx)], [0, 1, 0]]); xi = int(gx); yf = gy + (1-u)*34*K - (1-o)*20*K; yi = int(math.floor(yf)); M[1, 2] = yf-yi
        q = cv2.warpAffine(q, M, (g.shape[1]+1, g.shape[0]+1))*u*o; h, w = q.shape; C[yi:yi+h, xi:xi+w] += (CREAM - C[yi:yi+h, xi:xi+w])*q[..., None]
def frame(t):
    light = out3(t/.7); k = .30 + .70*light; C = BG*k + BEAM*light*(1-ez((t-1.0)/1.0)*.55); out = ez((t-4.95)/.45)
    if t < 5.4:
        put_type(C, t); put_mascot(C, t)
    C = C*(1-out) if out else C
    lo = ez((t-5.35)/.55)
    if lo: C = C*(1-lo) + LOGO*lo
    return np.clip(C + NOISE*(1-lo), 0, 255).astype(np.uint8)
if A.stills:
    ims = [Image.fromarray(frame(float(t))) for t in A.stills.split(',')]; S = Image.new('RGB', (W*len(ims), H))
    for i, im in enumerate(ims): S.paste(im, (W*i, 0))
    S.save(A.out); sys.exit()
cmd = ['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(A.fps), '-i', '-'] + (['-i', A.audio, '-c:a', 'aac', '-b:a', '256k'] if A.audio else []) + \
      ['-vf', 'scale=out_color_matrix=bt709', '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', '-t', str(END), A.out]
p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
for i in range(int(END*A.fps)): p.stdin.write(frame(i/A.fps).tobytes())
p.stdin.close(); sys.exit(p.wait())
