"""Atlas Buffett mix: Magnific VO + Magnific score (ducked under VO) + SFX on picture cues. Output: mix.wav (-14 LUFS)."""
import os, subprocess
import numpy as np
import edit as E

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 48000; N = int((E.END + 0.5) * SR); v = E.v
rng = np.random.default_rng(7)

def load(path):
    cmd = ['ffmpeg', '-v', 'error', '-i', path, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, np.float32).reshape(-1, 2).copy()
def sfx(n): return load(os.path.join(HERE, 'sfx', n + '.mp3'))
def db(x): return 10 ** (x / 20)
def place(bus, clip, t, g=0.0):
    i = int(round(t * SR))
    if i < 0: clip = clip[-i:]; i = 0
    j = min(len(bus), i + len(clip))
    if j > i: bus[i:j] += clip[:j - i] * db(g)
def st(x): return np.stack([x, x], -1).astype(np.float32)

# ---- VO ----
vo = load(os.path.join(HERE, 'audio', 'vo.mp3'))
VO = np.zeros((N, 2), np.float32); place(VO, vo, E.OFF)

# ---- ducking envelope from VO ----
mono = np.abs(VO[:, 0]); hop = 480
fr = mono[: len(mono) // hop * hop].reshape(-1, hop).mean(1)
act = (fr > 0.012).astype(float)
# hold 0.35 s, smooth attack 80 ms / release 450 ms
k = int(0.35 * SR / hop); held = np.convolve(act, np.ones(k), 'same') > 0
env = np.zeros(len(held)); a_at, a_rl = np.exp(-hop / (0.08 * SR)), np.exp(-hop / (0.45 * SR)); e = 0
for i, h in enumerate(held):
    tgt = 1.0 if h else 0.0; a = a_at if tgt > e else a_rl; e = a * e + (1 - a) * tgt; env[i] = e
env = np.interp(np.arange(N) / hop, np.arange(len(env)), env)

# ---- music ----
mu = load(os.path.join(HERE, 'music', 'score.mp3'))[:N]
MU = np.zeros((N, 2), np.float32); MU[:len(mu)] = mu
gain = db(-9) * (1 - env) + db(-19) * env
t = np.arange(N) / SR
gain *= np.clip(t / 1.2, 0, 1) * np.clip((E.END - t) / 3.0, 0, 1)
MU *= gain[:, None].astype(np.float32)

# ---- SFX ----
FX = np.zeros((N, 2), np.float32)
W = [sfx(f'sfx_whoosh{i}') for i in (1, 2, 3, 4)]
IMP = [sfx('sfx_impact2'), sfx('sfx_impact3'), sfx('sfx_impact4')]
BOOM = [sfx('impact_a'), sfx('impact_b')]
PAPER = [sfx('paper_a'), sfx('paper_b')]
TYPE, REG, SHUT = sfx('typewriter'), sfx('register'), sfx('sfx_shutter1')
VINYL, CLOCK = sfx('vinyl'), sfx('clock')

def riser(d=1.6):
    n = int(d * SR); tt = np.arange(n) / SR; u = tt / d
    x = rng.standard_normal(n); y = np.zeros(n); acc = 0.0
    a = np.exp(-2 * np.pi * (300 * 30 ** u) / SR)
    for i in range(n): acc = a[i] * acc + (1 - a[i]) * x[i]; y[i] = acc
    y /= np.abs(y).max() + 1e-9
    return st(y * u ** 2.2 * 0.7)
def tick(f=2400, d=0.03):
    n = int(d * SR); tt = np.arange(n) / SR
    return st(np.sin(2 * np.pi * f * tt) * np.exp(-tt / 0.006) * 0.5)
def count_ticks(t0, t1, g=-20):
    tt = t0
    while tt < t1:
        place(FX, tick(2000 + rng.integers(0, 600)), tt, g); tt += 0.055
def click():
    n = int(0.05 * SR); tt = np.arange(n) / SR
    return st((rng.standard_normal(n) * np.exp(-tt / 0.004) + np.sin(2 * np.pi * 900 * tt) * np.exp(-tt / 0.01)) * 0.5)

# transitions
wi = 0
for s0, fn, kind, d in E.SHOTS[1:]:
    if kind == 'push': place(FX, W[wi % 4], s0 - d / 2 - 0.05, -15); wi += 1
    elif kind == 'zoom': place(FX, W[wi % 4], s0 - d / 2, -14); place(FX, IMP[0], s0, -16); wi += 1
    elif kind == 'blur': place(FX, W[wi % 4], s0 - d / 2, -19); wi += 1
    elif kind == 'dip': place(FX, BOOM[wi % 2], s0, -11); wi += 1
    elif kind == 'cut': place(FX, IMP[1], s0, -10)
# cold open
place(FX, CLOCK[: int(3.2 * SR)] * np.linspace(1, 0, int(3.2 * SR))[:, None], 0.0, -12)
place(FX, TYPE, v(0.1), -12)
place(FX, SHUT, v(2.6), -14)
place(FX, riser(1.0), v(8.6) - 1.0, -14); count_ticks(v(8.6), v(10.9)); place(FX, IMP[2], v(11.0), -14)
count_ticks(v(12.85), v(14.2), -22)
place(FX, PAPER[0], v(15.95) - 0.1, -10)
place(FX, IMP[1], v(16.0), -14)
place(FX, IMP[0], v(20.2), -9)
place(FX, riser(1.6), v(27.15) - 1.6, -12); place(FX, BOOM[1], v(27.15), -8)
# chapter 1
place(FX, VINYL[: int(18 * SR)] if len(VINYL) > 0 else VINYL, v(30.0), -25)
for k in range(1, 4): place(FX, VINYL, v(30.0) + 20 * k, -25)
place(FX, PAPER[1], v(46.4), -12); place(FX, IMP[2], v(46.9), -10)
place(FX, tick(1500, 0.05), v(50.5), -14); place(FX, tick(900, 0.08), v(51.3), -14); place(FX, REG, v(53.6), -16)
place(FX, riser(1.6), v(57.0) - 1.6, -18); place(FX, IMP[0], v(56.95), -14)
cl = CLOCK
place(FX, cl[: int(3.0 * SR)] * np.linspace(1, 0.2, int(3.0 * SR))[:, None], v(58.3), -12)
place(FX, BOOM[0], v(61.3), -12)
place(FX, IMP[1], v(63.7), -11); count_ticks(v(65.1), v(66.2), -22)
# chapter 2
place(FX, PAPER[0], v(68.2), -11); place(FX, IMP[2], v(69.8), -7)
place(FX, SHUT, v(76.55), -14)
place(FX, tick(1200, 0.06), v(80.7), -16)
place(FX, tick(1400, 0.05), v(84.9), -18); place(FX, tick(1600, 0.05), v(85.8), -18)
# chapter 3
place(FX, BOOM[0], v(96.85), -12); place(FX, REG, v(99.35), -11)
place(FX, tick(800, 0.07), v(104.1), -12); place(FX, IMP[0], v(106.7), -10)
place(FX, BOOM[1], v(108.9), -12); place(FX, IMP[2], v(110.95), -8)
place(FX, IMP[0], v(121.6), -14)
for k in range(3): place(FX, tick(1700, 0.04), v(129.0) + k * 0.15, -16)
place(FX, IMP[1], v(131.3), -9)
place(FX, riser(2.0), v(134.5), -20)
# chapter 4
place(FX, TYPE, v(141.15), -14); place(FX, TYPE, v(144.55), -15); place(FX, TYPE, v(145.9), -15)
count_ticks(v(150.85), v(152.5), -23)
place(FX, REG, v(156.55), -12); count_ticks(v(163.35), v(164.5), -22)
place(FX, IMP[0], v(168.85), -14)
# chapter 5
count_ticks(v(182.6), v(183.9), -22)
for i in range(4): place(FX, tick(1300 + i * 200, 0.05), v(190.75) + i * 0.22, -16)
place(FX, IMP[2], v(194.7), -10)
# outro
count_ticks(v(212.2), v(213.3), -22); place(FX, BOOM[1], v(218.35), -14)
place(FX, BOOM[0], v(226.3) + 0.1, -12); place(FX, click(), v(228.95), -8)

mix = VO * db(0) + MU + FX
mix = np.tanh(mix * 0.95) / 0.95
raw = os.path.join(HERE, 'mix_raw.wav'); out = os.path.join(HERE, 'mix.wav')
import wave
with wave.open(raw, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(mix, -1, 1) * 32767).astype(np.int16).tobytes())
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', raw, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', str(SR), out], check=True)
print('done', out)
