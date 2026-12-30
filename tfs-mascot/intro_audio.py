"""Music and SFX for the Octo intro, fully synthesised plus the two whooshes already in this repo. python3 intro_audio.py OUT.wav (needs ffmpeg)"""
import sys, os, subprocess, numpy as np
SR = 48000; N = 7*SR; HERE = os.path.dirname(os.path.abspath(__file__)); rng = np.random.default_rng(5)
mus = np.zeros((N, 2)); fx = np.zeros((N, 2)); hz = lambda m: 440*2**((m-69)/12)
def put(b, x, t, g=1., pan=0.):
    i = int(t*SR); x = x[:max(0, N-i)]; x = np.stack([x*(1-max(0, pan)), x*(1+min(0, pan))], 1) if x.ndim == 1 else x; b[i:i+len(x)] += x*g
def tt(d): return np.arange(int(d*SR))/SR
def pluck(m, d=1.4):       # soft marimba
    t = tt(d); f = hz(m); return (np.sin(2*np.pi*f*t)*np.exp(-t/.32) + .32*np.sin(2*np.pi*3.93*f*t)*np.exp(-t/.06) + .12*np.sin(2*np.pi*2*f*t)*np.exp(-t/.2))*np.minimum(1, t/.003)
def pad(ms, d):
    t = tt(d); x = sum(np.sin(2*np.pi*hz(m)*(1+k)*t + p)*(.5 if k == .002 else 1) for m in ms for k, p in ((0, 0), (.002, 1), (-.002, 2))); return x/len(ms)/2.5*np.minimum(1, t/.5)*np.minimum(1, (d-t)/.6)
def bass(m, d=.55): t = tt(d); return np.tanh(1.6*np.sin(2*np.pi*hz(m)*t))*np.exp(-t/.28)*np.minimum(1, t/.004)
def noise(d, lo, hi):
    x = np.fft.rfft(rng.standard_normal(int(d*SR))); f = np.fft.rfftfreq(int(d*SR), 1/SR); x *= np.exp(-(f/hi)**4)*(1-np.exp(-(f/lo)**4)); x = np.fft.irfft(x, int(d*SR)); return x/np.abs(x).max()
def snap(): x = noise(.18, 1200, 5000); return x*np.exp(-tt(.18)/.022)
def shaker(): x = noise(.09, 5000, 12000); return x*np.exp(-tt(.09)/.02)
def bubble(f0, d=.13): t = tt(d); return np.sin(2*np.pi*np.cumsum(f0*(1+1.5*t/d))/SR)*np.exp(-t/.045)*np.minimum(1, t/.004)
def bell(m, d=2.4): t = tt(d); return sum(a*np.sin(2*np.pi*hz(m)*r*t)*np.exp(-t/k) for r, a, k in ((1, 1, .9), (2.0, .5, .6), (3.01, .3, .35), (4.2, .15, .2)))*np.minimum(1, t/.002)
B = .5; T0 = .45                       # 120 bpm, first beat as Octo rises
for c, (root, ch) in enumerate([(48, (60, 64, 67, 71)), (45, (57, 60, 64, 67)), (41, (57, 60, 65, 69)), (43, (59, 62, 67, 71))]):
    t = T0 + c*2*B*1.0; put(mus, pad(ch, 2*B+.5), t, .16)
    for k, o in enumerate((0, 2, 1, 3)): put(mus, pluck(ch[o]+12), t + k*B/2, .20, (-.3, .3, -.15, .15)[k])
    put(mus, bass(root-12), t, .30); put(mus, bass(root-12), t+.75*B*2*.75, .16)
    put(mus, snap(), t+B, .16)
    for k in range(4): put(mus, shaker(), t+k*B/2+B/4, .05, .2)
put(mus, pad((60, 64, 67, 71), 1.0), T0+4*2*B*1.0, .10)          # breath before the exit
for m, d in ((48, 0), (60, 0), (64, .03), (67, .06), (72, .09), (76, .12)): put(mus, pluck(m, 1.6), 5.45+d, .24)
put(mus, pad((48, 60, 64, 67, 72), 1.55), 5.42, .22); put(mus, bass(36, .9), 5.45, .4)
def load(n):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(HERE, '../tfs-promo/film/sfx', n), '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(r, np.float32).reshape(-1, 2).astype(float); return x/np.abs(x).max()
def at_peak(n, t, g): x = load(n); p = int(np.argmax(np.convolve(np.abs(x).mean(1), np.ones(2400)/2400, 'same'))); s = max(0, p-int(t*SR)); put(fx, x[s:], max(0, t-p/SR), g)
at_peak('sfx_whoosh1.mp3', .45, .30); at_peak('sfx_whoosh3.mp3', 4.85, .36)
for k in range(9): put(fx, bubble(330+rng.uniform(0, 420)), .35+k*.11+rng.uniform(0, .04), .16*(1-k/14), rng.uniform(-.5, .5))
for k in range(7): put(fx, bubble(420+k*60), 4.55+k*.07, .13, rng.uniform(-.5, .5))
for k, m in enumerate((84, 88, 91)): put(fx, bell(m, 1.6), 1.98+k*.06, .07, (-.3, 0, .3)[k])
put(fx, bell(84), 5.5, .07); put(fx, bell(91), 5.58, .05)
t = np.arange(N)/SR; x = mus*1.0 + fx; ir = noise(1.1, 200, 6000)*np.exp(-tt(1.1)/.28); L = N+len(ir)
x += .035*np.stack([np.fft.irfft(np.fft.rfft(x[:, c], L)*np.fft.rfft(np.roll(ir, c*331), L), L)[:N] for c in (0, 1)], 1)
x *= np.clip((7.0-t)/.35, 0, 1)[:, None]; x = np.tanh(x*1.1/np.abs(x).max())
p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'loudnorm=I=-15:TP=-1.5:LRA=9', '-ar', str(SR), sys.argv[1]], stdin=subprocess.PIPE); p.communicate(x.astype(np.float32).tobytes())
