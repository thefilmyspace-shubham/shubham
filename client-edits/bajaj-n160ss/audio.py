"""Audio mix for the Central Bajaj N160 SS reel: VO (ElevenLabs, Viraj) + Mixkit 'Sports Rock' ducked under the voice + paper/pop SFX.
  python3 audio.py  -> mix.wav
"""
import os, json, subprocess, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(HERE, 'assets', 'audio')
SR = 48000
END = 53.0

def load(path, sr=SR):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(sr), '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()

def db(x): return 10 ** (x / 20)
def place(mix, clip, t, gain=1.0):
    i = int(t * SR); n = min(len(clip), len(mix) - i)
    if n > 0: mix[i:i + n] += clip[:n] * gain

def pop_sfx(freq=520, dur=0.09, noise=0.5, seed=0):
    """short paper 'pop': noise burst + pitched blip"""
    rnd = np.random.default_rng(seed)
    n = int(dur * SR); t = np.arange(n) / SR
    env = np.exp(-t * 60)
    tone = np.sin(2 * np.pi * freq * t * (1 - 0.3 * t / dur)) * env
    nz = rnd.normal(0, 1, n) * np.exp(-t * 120) * noise
    # band-limit the noise a little
    k = np.ones(8) / 8; nz = np.convolve(nz, k, 'same')
    x = (tone * 0.8 + nz) * 0.9
    return np.stack([x, x], 1).astype(np.float32)

def thump(dur=0.25, f0=120):
    n = int(dur * SR); t = np.arange(n) / SR
    x = np.sin(2 * np.pi * (f0 * np.exp(-t * 8) + 40) * t) * np.exp(-t * 14)
    return np.stack([x, x], 1).astype(np.float32)

def main():
    N = int(END * SR)
    mix = np.zeros((N, 2), np.float32)
    vo = load(os.path.join(A, 'vo_take1.mp3'))
    vo_gain = db(-1.5) / (np.abs(vo).max() + 1e-6) * 0.95
    place(mix, vo, 0.0, vo_gain)

    # music: start on a downbeat, duck under the voice, full after the VO ends, fade out at END
    music = load(os.path.join(A, 'mixkit_sports_rock_78.mp3'))
    music_start = 0.0
    m = music[int(music_start * SR):int(music_start * SR) + N].copy()
    if len(m) < N: m = np.vstack([m, np.zeros((N - len(m), 2), np.float32)])
    # envelope: -17 dB under VO, -8 dB in gaps, full (-4 dB) after the last word, 1.2 s fade at the end
    env = np.full(N, db(-18), np.float32)
    words = json.load(open(os.path.join(A, 'vo_words.json')))
    speaking = np.zeros(N, bool)
    for w in words:
        speaking[int(max(0, w['start'] - 0.15) * SR):int((w['end'] + 0.35) * SR)] = True
    env[~speaking] = db(-11)
    last = words[-1]['end']
    env[int((last + 0.3) * SR):] = db(-5)
    # smooth the envelope (~250 ms)
    k = int(0.25 * SR); env = np.convolve(env, np.ones(k) / k, 'same')
    fade = np.ones(N, np.float32); nf = int(1.4 * SR); fade[-nf:] = np.linspace(1, 0, nf)
    fin = int(0.4 * SR); fade[:fin] *= np.linspace(0, 1, fin)
    m *= (env * fade)[:, None] / (np.abs(music).max() + 1e-6) * 0.9
    mix += m

    # SFX: a pop for every label/card entrance, a whoosh on each scene change, a thump on the big reveals
    pops = [0.0, 1.44, 2.6, 2.96, 3.0,                      # hook
            4.6, 5.84, 6.32, 6.72,                           # present
            8.5, 9.76, 10.4, 11.2, 13.92, 15.92,             # engine
            17.3, 18.16, 19.44, 20.16, 20.8, 21.6, 22.48, 23.6,   # modes
            24.6, 26.24, 28.16, 29.12,                       # crawl
            30.35, 31.92, 33.12, 33.6,                       # safety
            34.9, 36.4, 36.9, 38.28, 39.68,                  # tech
            41.5, 41.84, 43.12, 43.92,                       # summary
            45.05, 45.84, 46.4, 46.65, 46.9, 47.15,          # reveal
            48.25, 49.6, 50.0, 50.2, 50.6, 51.0]             # cta
    for i, t in enumerate(pops):
        place(mix, pop_sfx(freq=420 + (i * 37) % 220, seed=i), t + 0.03, db(-14))
    scene_starts = [4.55, 8.45, 17.25, 24.55, 30.3, 34.85, 41.15, 45.0, 48.2]
    wh = [load(os.path.join(A, 'sfx_whoosh%d.mp3' % k)) for k in (1, 2, 3, 4)]
    for i, t in enumerate(scene_starts):
        place(mix, wh[i % 4], t - 0.12, db(-13))
    for t in (6.32, 26.24, 41.15, 45.84, 49.6):
        place(mix, thump(), t + 0.05, db(-9))
    place(mix, load(os.path.join(A, 'sfx_impact3.mp3')), 45.84, db(-12))

    # soft limiter
    peak = np.abs(mix).max()
    if peak > 0.98: mix *= 0.98 / peak
    out = os.path.join(HERE, 'mix.wav')
    raw = mix.astype(np.float32).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', '-c:a', 'pcm_s16le', out], input=raw, check=True)
    print('wrote', out, 'peak', round(float(peak), 3))

if __name__ == '__main__':
    main()
