"""Split the Magnific hook VO (audio/hooks.mp3, 8 lines in one take) into audio/hookN.npy + audio/hooks.json (word timings)."""
import json, subprocess
import numpy as np

# word timings from Magnific alignment of audio/hooks.mp3 (seconds)
RAW = [("एक",.151,.24),("सौ",.32,.4),("साठ",.64,.96),("billion",1.2,1.6),("dollar...",1.64,2.48),("और",2.52,2.6),("बच्चों",2.64,2.92),("को?",2.96,3.6),("लगभग",3.64,4.08),("कुछ",4.24,4.4),("भी",4.48,4.533),("नहीं।",4.56,5.6),
("ग्यारह",5.84,6.16),("साल",6.24,6.4),("का",6.48,6.64),("Warren",6.72,6.96),("Buffett...",7.12,7.92),("और",7.96,8.04),("उसकी",8.08,8.48),("पहली",8.56,8.88),("बड़ी",9.12,9.28),("ग़लती।",9.36,10.32),
("Harvard",10.4,10.72),("ने",10.8,10.96),("Warren",11.04,11.28),("Buffett",11.44,11.68),("को",11.76,11.92),("reject",12.12,12.32),("कर",12.36,12.44),("दिया...",12.48,13.12),("और",13.16,13.28),("यहीं",13.36,13.6),("से",13.68,14.0),("उसकी",14.04,14.4),("क़िस्मत",14.42,14.72),("बदल",14.8,14.96),("गई।",15.04,15.76),
("Boss",15.84,16.08),("ने",16.16,16.24),("बस",16.28,16.56),("थोड़ा",16.64,16.96),("सा",17.04,17.12),("धोखा",17.2,17.44),("किया...",17.52,18.08),("और",18.12,18.24),("Buffett",18.32,18.64),("ने",18.68,18.96),("पूरी",19.0,19.28),("company",19.36,19.68),("ही",19.76,19.84),("ख़रीद",19.88,20.16),("ली।",20.2,20.8),
("दुनिया",20.88,21.12),("के",21.2,21.44),("सबसे",21.52,21.76),("बड़े",21.8,21.96),("investor",22.0,22.4),("का",22.48,22.64),("secret?",22.88,23.6),("Boring",23.64,23.92),("रहना।",24.0,24.72),
("अरबपति...",24.801,25.841),("लेकिन",25.881,26.081),("सुबह",26.161,26.401),("का",26.441,26.521),("नाश्ता?",26.561,27.361),("McDonald's",27.401,27.921),("से।",28.001,28.641),
("Warren",28.715,28.961),("Buffett",29.041,29.281),("ने",29.361,29.441),("अपने",29.494,29.761),("बच्चों",29.841,30.121),("के",30.161,30.241),("लिए,",30.321,30.721),("एक",30.761,31.041),("अजीब",31.081,31.441),("rule",31.481,31.601),("बनाया",31.681,31.921),("था।",32.001,32.721),
("Warren",32.801,33.041),("Buffett",33.121,33.441),("की",33.521,33.681),("सबसे",33.761,34.161),("बड़ी",34.201,34.381),("investment...",34.401,35.521),("पैसा",35.561,35.801),("नहीं",35.841,36.001),("था।",36.081,37.121)]
FIRSTS = [0, 12, 22, 37, 52, 61, 68, 80]
SR, hop = 48000, 240

groups = [RAW[f:(FIRSTS[i + 1] if i < 7 else len(RAW))] for i, f in enumerate(FIRSTS)]
a = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', 'audio/hooks.mp3', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                                 capture_output=True).stdout, np.float32)
rms = np.sqrt(np.convolve(a ** 2, np.ones(hop) / hop, 'same'))
def db(x): return 20 * np.log10(x + 1e-9)
cuts = [0.0]
for gi in range(1, 8):
    lo = groups[gi - 1][-1][1] + 0.15; hi = groups[gi][0][1] + 0.05
    i0, i1 = int(lo * SR), int(hi * SR); j = int(np.argmin(rms[i0:i1])); cuts.append((i0 + j) / SR)
    print(gi, groups[gi - 1][-1][0], '|', groups[gi][0][0], 'cut', round(cuts[-1], 3), round(float(db(rms[i0 + j])), 1), 'dB')
cuts.append(len(a) / SR)
out = []
for gi, g in enumerate(groups):
    i0, i1 = int(cuts[gi] * SR), int(cuts[gi + 1] * SR); r = db(rms[i0:i1]); act = np.where(r > -50)[0]
    s = i0 + max(0, act[0] - int(0.03 * SR)); e = i0 + min(i1 - i0, act[-1] + int(0.08 * SR))
    seg = a[s:e].copy(); f = int(0.01 * SR); g2 = int(0.04 * SR)
    seg[:f] *= np.linspace(0, 1, f); seg[-g2:] *= np.linspace(1, 0, g2)
    np.save(f'audio/hook{gi + 1}.npy', seg)
    out.append({'dur': round(len(seg) / SR, 3), 'words': [{'text': w[0], 's': round(w[1] - s / SR, 3), 'e': round(w[2] - s / SR, 3)} for w in g]})
    print(gi + 1, 'dur', round(len(seg) / SR, 2), ' '.join(w[0] for w in g))
json.dump(out, open('audio/hooks.json', 'w'), ensure_ascii=False, indent=0)
