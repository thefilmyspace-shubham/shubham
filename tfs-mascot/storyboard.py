"""Storyboard sheet for the mascot intro reel. python3 storyboard.py POSE_DIR OUT.png (POSE_DIR holds sb_hero/cheer/back/rise.png with alpha)"""
import sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
D, OUT = sys.argv[1:3]; FD = '../tfs-promo/film/fonts/'
W, H = 540, 960; CREAM, NAVY, INK = '#F2EDE4', '#28516F', '#0B0B0D'
ft = lambda n, s: ImageFont.truetype(FD + n, s)
IT, SB, MD, AN = 'PlayfairDisplay-Italic.ttf', 'InterTight-SemiBold.ttf', 'InterTight-Medium.ttf', 'Anton.ttf'
def pose(n, w):
    im = Image.open(f'{D}/sb_{n}.png'); im = im.crop(im.getbbox()); return im.resize((w, int(im.height*w/im.width)), Image.LANCZOS)
def glow(c0, c1, cx=.5, cy=.5, r=.62):
    y, x = np.mgrid[0:H, 0:W]; d = np.clip(np.hypot((x/W-cx)*W/H, y/H-cy)/r, 0, 1)[..., None]; d = d*d*(3-2*d)
    h = lambda c: np.array([int(c[i:i+2], 16) for i in (1, 3, 5)], float)
    return Image.fromarray((h(c0)*(1-d)+h(c1)*d).astype('uint8'))
def put(b, im, cx, cy): b.paste(im, (int(cx-im.width/2), int(cy-im.height/2)), im)
def txt(b, s, y, f, c, a='mm'): ImageDraw.Draw(b).text((W/2, y), s, font=f, fill=c, anchor=a)
def beam(b, a=70):
    l = Image.new('L', (W, H), 0); ImageDraw.Draw(l).polygon([(W/2-30, -20), (W/2+30, -20), (W+60, H), (-60, H)], fill=a); l = l.filter(ImageFilter.GaussianBlur(40))
    b.paste(Image.new('RGB', (W, H), '#FFE9BE'), (0, 0), l)
P = []
b = Image.new('RGB', (W, H), CREAM); d = ImageDraw.Draw(b)
d.pieslice((-400, 80-400+0, W+400, H+320), -90, 60, fill='#E1D9CB')
d.line((0, H/2, W, H/2), fill=INK, width=2); d.line((W/2, 0, W/2, H), fill=INK, width=2)
for r in (215, 190): d.ellipse((W/2-r, H/2-r, W/2+r, H/2+r), outline=INK, width=4)
txt(b, '3', H/2-12, ft(AN, 250), INK); P.append((b, '0.0-1.5s', 'COUNTDOWN', 'Film leader 3, 2, 1 with', 'projector sound'))
b = glow('#17364C', '#050C12', cy=.7); beam(b, 60); m = pose('rise', 400); put(b, m, W/2, H-90); P.append((b, '1.5-3.0s', 'THE ENTRY', 'Lights off. It swims up from', 'below into the spotlight'))
b = glow('#3E7399', '#0F2230'); put(b, pose('hero', 440), W/2, 500); txt(b, 'Meet the', 150, ft(SB, 38), CREAM); txt(b, 'new star', 212, ft(IT, 92), CREAM); txt(b, 'of The Filmy Space', 800, ft(SB, 38), CREAM)
P.append((b, '3.0-5.2s', 'HELLO', 'It waves and blinks. Text fades', 'in softly, never on the face'))
b = glow('#F6E2B4', '#C9A55C', r=.75); put(b, pose('back', 430), W/2, 520); txt(b, 'Eight arms.', 200, ft(IT, 88), NAVY); txt(b, 'Plans.  Shoots.  Edits.', 820, ft(SB, 40), NAVY)
P.append((b, '5.2-7.8s', 'FULL TURN', 'A slow 360 while the words', 'arrive one by one'))
b = glow('#3E7399', '#0F2230'); put(b, pose('cheer', 480), W/2, 540); txt(b, 'Your brand', 170, ft(SB, 40), CREAM); txt(b, 'is up next.', 240, ft(IT, 88), CREAM)
P.append((b, '7.8-9.6s', 'CHEER', 'Both arms go up, then it', 'swims off the top'))
b = Image.new('RGB', (W, H), '#000000'); lg = Image.open('../tfs-promo/film/logo.png').convert('RGB'); lg = lg.resize((W, int(lg.height*W/lg.width)), Image.LANCZOS); b.paste(lg, (0, H//2-lg.height//2))
P.append((b, '9.6-11.0s', 'LOGO', 'Original logo, unchanged.', 'No extra outro'))
G = 60; S = Image.new('RGB', (G + 3*(W+G), 170 + 2*(H+210)), '#111114'); d = ImageDraw.Draw(S)
d.text((G, 60), 'TFS MASCOT INTRO  ·  STORYBOARD  ·  9:16  ·  11s', font=ft('InterTight-ExtraBold.ttf', 50), fill=CREAM)
for i, (b, t, n, l1, l2) in enumerate(P):
    x, y = G + (i % 3)*(W+G), 160 + (i//3)*(H+210); m = Image.new('L', (W, H), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, W-1, H-1), 26, fill=255); S.paste(b, (x, y), m)
    ImageDraw.Draw(S).rounded_rectangle((x, y, x+W-1, y+H-1), 26, outline='#3A3A40', width=2)
    d.text((x, y+H+18), f'{i+1}  {n}', font=ft('InterTight-ExtraBold.ttf', 36), fill='#E4C584'); d.text((x+W, y+H+24), t, font=ft(MD, 28), fill='#9A9AA2', anchor='ra')
    d.text((x, y+H+66), l1, font=ft(MD, 32), fill=CREAM); d.text((x, y+H+106), l2, font=ft(MD, 32), fill=CREAM)
S.save(OUT)
