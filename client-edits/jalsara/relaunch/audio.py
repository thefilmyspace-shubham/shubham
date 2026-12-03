"""Audio for the Jalsara 2.0 relaunch reel: tightened voice + Mixkit music bed + SFX.
  python3 audio.py --src DIR --music m1116.mp3 --out mix.wav [--no-music]
"""
import argparse, os, subprocess, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import edit as E

SR = 48000
SFXD = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(HERE))), 'tfs-promo', 'audio')

def load(path, ss=0.0, t=None, ch=1):
    cmd = ['ffmpeg', '-v', 'error', '-ss', f'{ss:.3f}', '-i', path] + (['-t', f'{t:.3f}'] if t else []) + \
          ['-vn', '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-']
    a = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32)
    return a.reshape(-1, ch) if ch > 1 else a

def fade(a, fi=0.008, fo=0.012):
    a = a.copy(); n1, n2 = int(fi * SR), int(fo * SR)
    a[:n1] *= np.linspace(0, 1, n1); a[-n2:] *= np.linspace(1, 0, n2); return a

def db(x): return 10 ** (x / 20)

def add(bus, a, t, g=1.0):
    i = int(round(t * SR))
    if i >= len(bus): return
    j = min(len(bus), i + len(a)); bus[i:j] += a[:j - i] * g

def tick(f=1500, d=0.06):
    n = int(d * SR); tt = np.arange(n) / SR
    return (np.sin(2 * np.pi * f * tt * (1 + 0.6 * np.exp(-tt * 60))) * np.exp(-tt * 55)).astype(np.float32)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True); ap.add_argument('--music', required=True)
    ap.add_argument('--out', default='mix.wav'); ap.add_argument('--no-music', action='store_true')
    ap.add_argument('--drop', type=float, default=15.30)            # House Fest drop (first full-energy bar)
    ap.add_argument('--music-db', type=float, default=-12.0); ap.add_argument('--duck', type=float, default=0.30)
    a = ap.parse_args()
    N = int((E.END + 0.2) * SR)
    voice = np.zeros(N, np.float32)
    # per-clip level match on voiced samples
    gains = {}
    for c in sorted({p[1] for p in E.PIECES}):
        x = load(os.path.join(a.src, f'clip{c}.mp4'))
        v = x[np.abs(x) > 0.01]
        gains[c] = db(-19) / (np.sqrt(np.mean(v ** 2)) + 1e-9)
    for k, c, s0, s1, g in E.PIECES:
        x = load(os.path.join(a.src, f'clip{c}.mp4'), s0, s1 - s0)
        add(voice, fade(x) * gains[c], E.P[k][3])
    # voice chain: HPF, gentle de-ess/presence, compressor
    tmp_in, tmp_v = a.out + '.v_in.f32', a.out + '.v.f32'
    voice.tofile(tmp_in)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', tmp_in,
                    '-af', 'highpass=f=85,equalizer=f=220:t=q:w=1:g=-2,equalizer=f=3500:t=q:w=1.2:g=2.5,'
                           'acompressor=threshold=-22dB:ratio=3.5:attack=6:release=120:makeup=4dB,alimiter=limit=0.89',
                    '-f', 'f32le', tmp_v], check=True)
    voice = np.fromfile(tmp_v, np.float32)[:N]; voice = np.pad(voice, (0, N - len(voice)))
    os.remove(tmp_in); os.remove(tmp_v)

    sfx = np.zeros(N, np.float32)
    wh = load(os.path.join(SFXD, 'sfx_whoosh2.mp3'))
    imp = load(os.path.join(SFXD, 'sfx_impact3.mp3'))
    imp2 = load(os.path.join(SFXD, 'sfx_impact2.mp3'))
    # rewind into the flashback
    rw = load(os.path.join(SFXD, 'sfx_whoosh1.mp3'))[::-1][-int(1.4 * SR):]
    add(sfx, fade(rw, 0.3, 0.05), 0.0, db(-12))
    for s in E.SHOTS:
        if s[2] == 'card':
            add(sfx, wh, max(0, s[0] - 0.12), db(-11))
    hits = [E.ot('A3', 9.80), E.po('A8') + 0.03, E.ot('C2', 12.97), E.ot('C2', 13.22), E.ot('E1', 15.36),
            E.ot('A1', 5.74), E.po('B1')]
    for t in hits: add(sfx, imp, t, db(-9))
    add(sfx, imp2, E.ot('G2', 6.40), db(-10))
    for _, t, _ in E.LIST: add(sfx, tick(1300), t + 0.08, db(-13))
    for t in [E.ot('B4', 7.16), E.ot('B4', 7.72), E.ot('B2', 3.06)]: add(sfx, tick(1700), t, db(-14))
    for i in range(8): add(sfx, tick(2200 + 140 * i, 0.03), E.ot('B3', 5.30) + i * 0.32, db(-22))

    add(sfx, imp, E.po('A2'), db(-10))                                # hit on the first present-day cut
    mono = voice + sfx
    bus = np.stack([mono, mono], 1)
    if not a.no_music:
        # Music: Mixkit 113 "House Fest" (EDM, 123 BPM), stereo, played continuously.
        # The flashback rides the build before the track's drop (15.30 s) through a low-pass sweep that
        # opens up, so the drop lands exactly on the first present-day cut.
        cut = E.po('A2')
        off = a.drop - cut                                               # track time = out time + off
        m = load(a.music, 0.0, None, ch=2)
        mm = np.zeros((N, 2), np.float32)
        s0 = int(off * SR); seg = m[s0:s0 + N]; mm[:len(seg)] = seg
        # low-pass sweep 300 Hz -> 9 kHz over the flashback (two cascaded one-pole filters, log sweep)
        n = int(cut * SR)
        fc = np.exp(np.linspace(np.log(300), np.log(9000), n)) ** 1.0
        al = (1 - np.exp(-2 * np.pi * fc / SR)).astype(np.float64)
        x = mm[:n].astype(np.float64); y1 = np.zeros(2); y2 = np.zeros(2); out = np.empty_like(x)
        for i in range(n):
            y1 += al[i] * (x[i] - y1); y2 += al[i] * (y1 - y2); out[i] = y2
        mm[:n] = (out * np.linspace(0.55, 1.0, n)[:, None] ** 0.5).astype(np.float32)
        # 1-beat gap right before the drop for punch
        g0 = int((cut - 60 / 123 * 0.5) * SR); mm[g0:int(cut * SR)] *= np.linspace(1, 0, int(cut * SR) - g0)[:, None] ** 2
        env = np.ones(N, np.float32)
        fo0 = int((E.END - 1.4) * SR); env[fo0:] = np.linspace(1, 0, N - fo0) ** 1.4
        ve = np.abs(voice); k = int(0.12 * SR)
        ve = np.convolve(ve, np.ones(k) / k, 'same')
        duck = 1 - a.duck * np.clip(ve / 0.04, 0, 1)
        bus += mm * (env * duck * db(a.music_db))[:, None]
    pk = np.max(np.abs(bus)); bus *= 0.95 / pk if pk > 0.95 else 1.0
    tmp = a.out + '.f32'; bus.astype(np.float32).tofile(tmp)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', tmp,
                    '-af', 'loudnorm=I=-14:TP=-1.0:LRA=9', '-ar', str(SR), '-ac', '2', a.out], check=True)
    os.remove(tmp)

if __name__ == '__main__':
    main()
