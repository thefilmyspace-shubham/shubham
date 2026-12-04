"""Premiere-style workspace picture: Project panel + Program Monitor (real frame from the export at the playhead) + the timeline image.
Not a Premiere screenshot. Run premiere_timeline_image.py first.  python3 premiere_workspace_image.py"""
import os, subprocess, io
from PIL import Image, ImageDraw, ImageFont
P = os.path.dirname(os.path.abspath(__file__)); M = P + '/capcut/CentralBajaj_N160SS/media'
PH = 7.6
F = lambda s, b=False: ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-%s.otf' % ('SemiBold' if b else 'Regular'), s)
f13, f15, f16, fb, ftc = F(15), F(16), F(18, True), F(17, True), F(30)
tl = Image.open(P + '/exports/timeline_premiere_style.png')
W = tl.width; TOPH = 820; H = TOPH + 8 + tl.height
img = Image.new('RGB', (W, H), (18, 18, 18)); dr = ImageDraw.Draw(img)
def tab(x, y, w, title, active=True):
    dr.rectangle([x, y, x + w, y + 44], fill=(35, 35, 35))
    dr.text((x + 16, y + 12), title, font=f16, fill=(225, 225, 225) if active else (140, 140, 140))
    if active:
        tw = dr.textlength(title, font=f16); dr.line([x + 10, y + 42, x + 26 + tw, y + 42], fill=(60, 130, 230), width=3)
        for k in range(3): dr.line([x + 30 + tw, y + 17 + k * 5, x + 42 + tw, y + 17 + k * 5], fill=(150, 150, 150), width=2)
# ---- Project panel (left)
PW = 1180
dr.rectangle([0, 0, PW, TOPH], fill=(29, 29, 29)); tab(0, 0, PW, 'Project: CentralBajaj_N160SS')
tw = dr.textlength('Project: CentralBajaj_N160SS', font=f16)
dr.text((tw + 80, 12), 'Media Browser', font=f16, fill=(140, 140, 140)); dr.text((tw + 250, 12), 'Effects', font=f16, fill=(140, 140, 140))
dr.text((16, 56), 'CentralBajaj_N160SS.prproj', font=f13, fill=(150, 150, 150))
dr.rounded_rectangle([PW - 330, 52, PW - 20, 80], 4, fill=(22, 22, 22)); dr.text((PW - 318, 56), 'Search', font=f13, fill=(100, 100, 100))
items = ['CentralBajaj_PulsarN160SS_Features', '01_hook_bg.png', '02_present_bg.png', '03_engine_bg.png', '04_modes_bg.png', '05_crawl_bg.png',
         '06_safety_bg.png', '07_tech_bg.png', '08_summary_bg.png', '09_reveal_bg.png', '10_cta_bg.png', 'VO_Viraj_take1.mp3',
         '02_present_04.png', '03_engine_05.png', '04_modes_02.png', '07_tech_01.png', '09_reveal_01.png', 'Music_Mixkit_SportsRock.mp3']
def frame_at(t, w, h):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t), '-i', P + '/exports/CentralBajaj_PulsarN160SS_Features_4K60.mp4',
                          '-frames:v', '1', '-f', 'image2', '-c:v', 'png', '-'], capture_output=True).stdout
    return Image.open(io.BytesIO(raw)).convert('RGB').resize((w, h), Image.LANCZOS)
cols, tw_, th_ = 6, 172, 118; gx, gy = 20, 96
for i, n in enumerate(items):
    c, r = i % cols, i // cols; x = gx + c * (tw_ + 20); y = gy + r * (th_ + 62)
    dr.rectangle([x, y, x + tw_, y + th_], fill=(12, 12, 12))
    if n.endswith('.mp3'):
        import numpy as np
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', M + '/' + n, '-ac', '1', '-ar', '2000', '-f', 'f32le', '-'], capture_output=True).stdout
        a = np.abs(np.frombuffer(raw, np.float32)); a = a / (a.max() + 1e-6); step = max(1, len(a) // tw_)
        for k in range(tw_ - 8):
            v = float(a[k * step:(k + 1) * step].max()) * (th_ / 2 - 12)
            dr.line([x + 4 + k, y + th_ / 2 - v, x + 4 + k, y + th_ / 2 + v], fill=(52, 158, 128))
    else:
        im = frame_at(PH, 64, 114) if i == 0 else Image.open(M + '/' + n).convert('RGBA').resize((64, 114), Image.LANCZOS)
        bgc = Image.new('RGB', im.size, (12, 12, 12))
        if im.mode == 'RGBA': bgc.paste(im, (0, 0), im)
        else: bgc = im
        img.paste(bgc, (x + (tw_ - 64) // 2, y + 2))
    if i == 0:
        dr.rectangle([x, y, x + tw_, y + th_], outline=(60, 130, 230), width=3)
    lab = n
    while dr.textlength(lab, font=f13) > tw_: lab = lab[:-1]
    dr.text((x, y + th_ + 6), lab, font=f13, fill=(200, 200, 200))
    dr.text((x, y + th_ + 26), ['00:00:53:00', ''][0] if i == 0 else ('00:00:50:36' if 'VO' in n else '00:00:53:00' if 'Music' in n else ''), font=f13, fill=(120, 120, 120))
dr.text((16, TOPH - 30), '95 items   1 sequence', font=f13, fill=(120, 120, 120))
# ---- Program monitor (right)
X0 = PW + 8
dr.rectangle([X0, 0, W, TOPH], fill=(29, 29, 29)); tab(X0, 0, W - X0, 'Program: CentralBajaj_PulsarN160SS_Features')
vh = 640; vw = int(vh * 9 / 16); vx = X0 + (W - X0 - vw) // 2; vy = 56
dr.rectangle([X0 + 8, vy - 4, W - 8, vy + vh + 4], fill=(10, 10, 10))
img.paste(frame_at(PH, vw, vh), (vx, vy))
by = vy + vh + 14
dr.text((X0 + 18, by), '00:00:07:36', font=ftc, fill=(78, 155, 255))
for lx, lt in ((X0 + 210, 'Fit'), (W - 330, 'Full')):
    dr.text((lx, by + 8), lt, font=f15, fill=(190, 190, 190)); ax = lx + dr.textlength(lt, font=f15) + 10
    dr.polygon([(ax, by + 15), (ax + 10, by + 15), (ax + 5, by + 21)], fill=(170, 170, 170))
dr.text((W - 210, by + 6), '00:00:53:00', font=F(22), fill=(200, 200, 200))
# mini scrubber + transport
sy = by + 50; dr.line([X0 + 18, sy, W - 18, sy], fill=(70, 70, 70), width=2)
px = X0 + 18 + (W - X0 - 36) * PH / 53; dr.polygon([(px - 7, sy - 10), (px + 7, sy - 10), (px, sy)], fill=(60, 130, 230))
cx = X0 + (W - X0) // 2; ty = sy + 30; col = (190, 190, 190)
def tri(x, y, s, left=False):
    pts = [(x + s, y - s), (x + s, y + s), (x - s, y)] if left else [(x - s, y - s), (x - s, y + s), (x + s, y)]
    dr.polygon(pts, fill=col)
dr.rectangle([cx - 150, ty - 9, cx - 147, ty + 9], fill=col); tri(cx - 132, ty, 9, True)       # go to in
tri(cx - 70, ty, 8, True); dr.rectangle([cx - 84, ty - 8, cx - 81, ty + 8], fill=col)          # step back
tri(cx, ty, 13)                                                                                   # play
dr.rectangle([cx + 81, ty - 8, cx + 84, ty + 8], fill=col); tri(cx + 70, ty, 8)                 # step fwd
tri(cx + 132, ty, 9); dr.rectangle([cx + 147, ty - 9, cx + 150, ty + 9], fill=col)              # go to out
img.paste(tl, (0, TOPH + 8))
img.save(P + '/exports/premiere_workspace.png'); print(img.size)
