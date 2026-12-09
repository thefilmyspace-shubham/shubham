"""Grade every visual into the one-colour Atlas look (warm ink -> gold -> cream duotone) and build cutout shadows.
Output: graded/<name>.png (RGBA for cutouts, RGB jpg for plates)."""
import glob, os
import numpy as np
from PIL import Image, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'graded'); os.makedirs(OUT, exist_ok=True)
SH, MID, HI = np.array([10, 9, 8.]), np.array([150, 112, 62.]), np.array([246, 234, 210.])

def grade(rgb, keep=0.22, contrast=1.12):
    x = rgb.astype(np.float32) / 255
    L = 0.2126 * x[..., 0] + 0.7152 * x[..., 1] + 0.0722 * x[..., 2]
    L = np.clip((L - 0.5) * contrast + 0.5, 0, 1)
    L = L * L * (3 - 2 * L) * 0.55 + L * 0.45          # gentle S-curve
    a = np.clip(L / 0.5, 0, 1)[..., None]; b = np.clip((L - 0.5) / 0.5, 0, 1)[..., None]
    duo = np.where(L[..., None] < 0.5, SH + (MID - SH) * a, MID + (HI - MID) * b) / 255
    desat = x * 0.5 + L[..., None] * 0.5
    y = duo * (1 - keep) + desat * keep
    return (np.clip(y, 0, 1) * 255).astype(np.uint8)

for f in sorted(glob.glob(os.path.join(HERE, 'assets', 'g_*.png'))):
    n = os.path.basename(f)[:-4]
    im = np.asarray(Image.open(f).convert('RGB'))
    Image.fromarray(grade(im)).save(os.path.join(OUT, n + '.jpg'), quality=93)
    print(n)
for f in sorted(glob.glob(os.path.join(HERE, 'assets', 'cut_*.png'))):
    n = os.path.basename(f)[:-4]
    im = Image.open(f).convert('RGBA'); arr = np.asarray(im)
    g = grade(arr[..., :3], keep=0.3, contrast=1.08)
    out = np.dstack([g, arr[..., 3]])
    bb = Image.fromarray(arr[..., 3]).getbbox(); Image.fromarray(out).crop(bb).save(os.path.join(OUT, n + '.png'))
    al = Image.fromarray(arr[..., 3]).crop(bb)
    pad = int(max(al.size) * 0.08)
    sh = Image.new('L', (al.width + 2 * pad, al.height + 2 * pad), 0); sh.paste(al, (pad, pad))
    sh = sh.filter(ImageFilter.GaussianBlur(pad / 2.5))
    z = np.zeros((sh.height, sh.width, 4), np.uint8); z[..., 3] = (np.asarray(sh) * 0.75).astype(np.uint8)
    Image.fromarray(z).save(os.path.join(OUT, n + '_shadow.png')); print(n, bb, pad)
# dark paper background
p = Image.open(os.path.join(HERE, 'assets', 'paper2k.jpg')).convert('L').resize((1920, 1080))
pa = np.asarray(p).astype(np.float32) / 255; pa = (pa - pa.mean()) * 1.4
base = np.array([16, 14, 11.]) / 255
yy, xx = np.mgrid[0:1080, 0:1920]; r = np.sqrt(((xx - 960) / 960) ** 2 + ((yy - 540) / 540) ** 2)
glow = np.clip(1 - r * 0.75, 0, 1)[..., None] * np.array([0.05, 0.04, 0.025])
bg = np.clip(base + glow + pa[..., None] * 0.035, 0, 1)
Image.fromarray((bg * 255).astype(np.uint8)).save(os.path.join(OUT, 'bg_dark.jpg'), quality=95)
cream = np.clip(np.array([236, 226, 205.]) / 255 + pa[..., None] * 0.06 - (r[..., None] * 0.08), 0, 1)
Image.fromarray((cream * 255).astype(np.uint8)).save(os.path.join(OUT, 'bg_cream.jpg'), quality=95)
# grain tiles
rng = np.random.default_rng(3)
for i in range(8):
    n = rng.standard_normal((540, 960)) * 0.5 + 0.5
    Image.fromarray((np.clip(n, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, f'grain{i}.png'))
