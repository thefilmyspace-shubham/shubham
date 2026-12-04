"""Build an editable CapCut draft (timeline) of the Central Bajaj N160 SS reel.

Every label / sticker / card / photo from render.py becomes its own image layer on the CapCut timeline,
animated with CapCut keyframes (position, scale, rotation) sampled from the exact same motion as the render.
Backgrounds per scene, VO, music (ducking as volume keyframes) and SFX are separate tracks.

  python3 capcut_export.py            -> capcut/CentralBajaj_N160SS/  (+ exports/CentralBajaj_N160SS_CapCut.zip)

Layer PNGs are 2160x3840 (2x of the 1080x1920 canvas) with the element drawn at the centre, so CapCut's
default "fit to canvas" gives scale 1.0 = native size and rotation/scale pivot = element centre
(for hanging items the pivot is the point where the thread is tied).
Scene changes are a "push": the old paper sheet moves out while the new one moves in (keyframed),
so the layers of two neighbouring scenes never have to overlap in depth.
"""
import os, sys, json, math, shutil, zipfile, subprocess, uuid
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import render as R
import audio as AU
import pycapcut as cc
from pycapcut import KeyframeProperty as KP

NAME = 'CentralBajaj_N160SS'
OUT_ROOT = os.path.join(HERE, 'capcut')
DRAFT = os.path.join(OUT_ROOT, NAME)
MEDIA = os.path.join(DRAFT, 'media')
TOKEN = '__MEDIA_DIR__'
FPS = 60
SC = 2.0                       # layer PNG density (2160x3840)
PW, PH = int(R.W * SC), int(R.H * SC)
T = R.TRANS                    # push duration
US = 1_000_000

def us(t): return int(round(t * US))

# ---------------------------------------------------------------- recording
class Rec:
    """records every popin/slide_in/hanging call of a scene function at one time instant"""
    def __init__(self): self.items = []

REC = None
STATIC = False   # True while drawing the static background layer (sprites skipped, road/map/lines drawn)

def rec_popin(c, im, cx, cy, lt, rot=0.0, dur=0.3, wob=1.0):
    if STATIC: return
    if lt < 0: REC.items.append(('sprite', im, None)); return
    sc = R.pop(lt, dur)
    r = rot + (wob * 6 * (1 - R.clamp(lt / dur)) if lt < dur else 0)
    REC.items.append(('sprite', im, (cx, cy, sc, r) if sc > 0.01 else None))

def rec_slide(c, im, cx, cy, lt, frm='left', dur=0.35, dist=500, rot=0.0):
    if STATIC: return
    if lt < 0: REC.items.append(('sprite', im, None)); return
    u = R.ease_out(R.clamp(lt / dur))
    ox = (-dist if frm == 'left' else dist if frm == 'right' else 0) * (1 - u)
    oy = (-dist if frm == 'top' else dist if frm == 'bottom' else 0) * (1 - u)
    REC.items.append(('sprite', im, (cx + ox, cy + oy, 1.0, rot)))

def rec_hanging(c, im, cx, top_y, lt, string_from=0, amp=8, freq=1.1, damp=0.8, drop_dist=700, pre=0.0):
    if STATIC: return
    if lt < 0:
        REC.items.append(('string', None, None)); REC.items.append(('hang', im, None)); return
    dy = R.drop(lt, 0.5, drop_dist)
    ang = R.swing(lt - 0.35, amp, freq, damp) if lt > 0.35 else 0
    REC.items.append(('string', None, (cx, top_y + dy, 1.0, 0.0)))
    REC.items.append(('hang', im, (cx, top_y + dy, 1.0, ang)))

R.popin, R.slide_in, R.hanging = rec_popin, rec_slide, rec_hanging

DIRS = ['bottom', 'right', 'left', 'top']
def push_offset(idx, t):
    """(dx, dy) in design px for scene idx at absolute time t (incoming and outgoing push)"""
    name, t0, t1, col = R.SCENES[idx]
    dx = dy = 0.0
    if idx > 0 and t < t0 + T:
        u = R.ease_out(R.clamp((t - t0) / T)); d = DIRS[idx % 4]; k = 1 - u
        if d == 'bottom': dy += R.H * k
        elif d == 'top': dy -= R.H * k
        elif d == 'right': dx += R.W * k
        else: dx -= R.W * k
    if idx + 1 < len(R.SCENES) and t >= t1:
        u = R.ease_out(R.clamp((t - t1) / T)); d = DIRS[(idx + 1) % 4]
        if d == 'bottom': dy -= R.H * u
        elif d == 'top': dy += R.H * u
        elif d == 'right': dx -= R.W * u
        else: dx += R.W * u
    return dx, dy

def scene_end(idx):
    name, t0, t1, col = R.SCENES[idx]
    return min(R.END, t1 + T) if idx + 1 < len(R.SCENES) else R.END

def record_scene(idx):
    """returns list of elements: dict(kind, im, samples=[(t,x,y,sc,rot)])"""
    global REC
    name, t0, t1, col = R.SCENES[idx]
    dummy = Image.new('RGBA', (4, 4))
    elems = None
    n0, n1 = int(math.floor(t0 * FPS)), int(math.ceil(scene_end(idx) * FPS))
    for n in range(n0, n1 + 1):
        t = min(n / FPS, scene_end(idx))
        if t < t0: continue
        REC = Rec()
        R.SCENE_FN[name](dummy, t - t0, t1 - t0)
        if elems is None:
            elems = [dict(kind=k, im=None, samples=[]) for k, _, _ in REC.items]
        assert len(elems) == len(REC.items), 'element count changed inside scene %s' % name
        dx, dy = push_offset(idx, t)
        for e, (k, im, st) in zip(elems, REC.items):
            if im is not None and e['im'] is None: e['im'] = im
            if st is not None:
                x, y, scl, rot = st
                e['samples'].append((t, x + dx, y + dy, scl, rot))
    # a thread belongs to the next 'hang' element; drop elements that never appear
    return [e for e in elems if e['samples']]

def static_layer(idx):
    """paper background + road / map / clothesline drawn by the scene"""
    global STATIC, REC
    name, t0, t1, col = R.SCENES[idx]
    c = R.bg_frame(col, 0.0, t1 - t0, strength=0.5 if col in (R.NAVY, R.CHAR) else 0.6).copy()
    STATIC = True; REC = Rec()
    R.SCENE_FN[name](c, (t1 - t0) * 0.5, t1 - t0)
    STATIC = False
    return c

# ---------------------------------------------------------------- layer images
def sprite_png(im, path, pivot='center'):
    canvas = Image.new('RGBA', (PW, PH), (0, 0, 0, 0))
    if pivot == 'center':
        R.blit(canvas, im, (PW - im.width) // 2, (PH - im.height) // 2)
    else:  # 'top': the element's top-centre sits on the canvas centre (thread pivot)
        R.blit(canvas, im, (PW - im.width) // 2, PH // 2)
    canvas.save(path, optimize=True)

def string_png(path):
    canvas = Image.new('RGBA', (PW, PH), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)
    d.line((PW // 2, 0, PW // 2, PH // 2), fill=(70, 50, 36, 230), width=int(3 * SC))
    canvas.save(path, optimize=True)

# ---------------------------------------------------------------- keyframe simplification
def rdp(ts, vs, tol):
    """indices of a piecewise-linear approximation within tol (Ramer-Douglas-Peucker)"""
    n = len(ts)
    if n <= 2: return list(range(n))
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    ts = np.asarray(ts); vs = np.asarray(vs)
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        seg_t = ts[a + 1:b]
        lin = vs[a] + (vs[b] - vs[a]) * (seg_t - ts[a]) / (ts[b] - ts[a])
        err = np.abs(vs[a + 1:b] - lin)
        i = int(np.argmax(err))
        if err[i] > tol:
            m = a + 1 + i; keep[m] = True
            stack.append((a, m)); stack.append((m, b))
    return list(np.nonzero(keep)[0])

def to_capcut(x, y, scl, rot):
    return ((x - R.W / 2) / (R.W / 2), (R.H / 2 - y) / (R.H / 2), scl, -rot)

def add_visual(script, track, path, samples, start, end):
    mat = cc.VideoMaterial(path)
    cs = [to_capcut(*s[1:]) for s in samples]
    tx0, ty0, s0, r0 = cs[0]
    seg = cc.VideoSegment(mat, cc.Timerange(us(start), us(end) - us(start)),
                          clip_settings=cc.ClipSettings(transform_x=tx0, transform_y=ty0, scale_x=s0, scale_y=s0, rotation=r0))
    ts = [s[0] - start for s in samples]
    nkf = 0
    for j, (prop, tol) in enumerate([(KP.position_x, 0.0025), (KP.position_y, 0.0015), (KP.uniform_scale, 0.006), (KP.rotation, 0.25)]):
        vs = [c[j] for c in cs]
        if max(vs) - min(vs) < tol: continue
        for i in rdp(ts, vs, tol):
            seg.add_keyframe(prop, us(max(0.0, ts[i])), float(vs[i])); nkf += 1
    script.add_segment(seg, track)
    return nkf

# ---------------------------------------------------------------- audio helpers
def wav(path, x):
    x = np.clip(x, -1, 1).astype(np.float32)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(AU.SR), '-i', '-', '-c:a', 'pcm_s16le', path],
                   input=x.tobytes(), check=True)

def peak(path): return float(np.abs(AU.load(path)).max()) + 1e-6

# ---------------------------------------------------------------- main
def main():
    R.SC = SC
    if os.path.exists(DRAFT): shutil.rmtree(DRAFT)
    os.makedirs(OUT_ROOT, exist_ok=True)
    folder = cc.DraftFolder(OUT_ROOT)
    script = folder.create_draft(NAME, 1080, 1920, fps=30, maintrack_adsorb=False, allow_replace=True)
    os.makedirs(MEDIA)

    # --- record all scenes
    scenes = []
    for idx in range(len(R.SCENES)):
        el = record_scene(idx)
        scenes.append(el)
        print('scene', R.SCENES[idx][0], 'elements', len(el), flush=True)

    # --- tracks: two groups (even / odd scenes) so neighbouring scenes can overlap during the push
    ngroup = [max((len(scenes[i]) for i in range(g, len(scenes), 2)), default=0) for g in (0, 1)]
    rel = 0
    for g in (0, 1):
        script.add_track(cc.TrackType.video, 'BG %s' % 'AB'[g], relative_index=rel); rel += 1
    for g in (0, 1):
        for j in range(ngroup[g]):
            script.add_track(cc.TrackType.video, '%s layer %02d' % ('AB'[g], j + 1), relative_index=rel); rel += 1

    string_path = os.path.join(MEDIA, 'thread.png'); string_png(string_path)
    total_kf = 0; nlayers = 0
    for idx, el in enumerate(scenes):
        name, t0, t1, col = R.SCENES[idx]
        g = idx % 2
        # background
        bgp = os.path.join(MEDIA, '%02d_%s_bg.png' % (idx + 1, name))
        static_layer(idx).convert('RGB').save(bgp, optimize=True)   # opaque: semi-transparent road/map strokes must not show the layers below
        bs = [(t, R.W / 2 + push_offset(idx, t)[0], R.H / 2 + push_offset(idx, t)[1], 1.0, 0.0)
              for t in np.arange(t0, scene_end(idx) + 1e-6, 1 / FPS)]
        total_kf += add_visual(script, 'BG %s' % 'AB'[g], bgp, bs, t0, scene_end(idx))
        # elements
        for j, e in enumerate(el):
            if e['kind'] == 'string':
                path = string_path
                # place the thread's lower end on the pivot: png centre = pivot
            else:
                path = os.path.join(MEDIA, '%02d_%s_%02d.png' % (idx + 1, name, j + 1))
                sprite_png(e['im'], path, pivot='top' if e['kind'] == 'hang' else 'center')
            smp = e['samples']
            start = smp[0][0]
            total_kf += add_visual(script, '%s layer %02d' % ('AB'[g], j + 1), path, smp, start, scene_end(idx))
            nlayers += 1

    # --- audio
    A = os.path.join(HERE, 'assets', 'audio')
    words = json.load(open(os.path.join(A, 'vo_words.json')))
    vo_src = os.path.join(A, 'vo_take1.mp3'); vo = os.path.join(MEDIA, 'VO_Viraj_take1.mp3'); shutil.copy(vo_src, vo)
    script.add_track(cc.TrackType.audio, 'VO')
    vo_gain = AU.db(-1.5) / peak(vo) * 0.95
    vo_mat = cc.AudioMaterial(vo)
    vo_seg = cc.AudioSegment(vo_mat, cc.Timerange(0, vo_mat.duration - 1000), volume=round(vo_gain, 3))
    script.add_segment(vo_seg, 'VO')

    mus = os.path.join(MEDIA, 'Music_Mixkit_SportsRock.mp3'); shutil.copy(os.path.join(A, 'mixkit_sports_rock_78.mp3'), mus)
    script.add_track(cc.TrackType.audio, 'Music')
    mseg = cc.AudioSegment(cc.AudioMaterial(mus), cc.Timerange(0, us(R.END)), volume=1.0)
    # ducking envelope (same as audio.py), as volume keyframes
    N = int(R.END * 100)
    tt = np.arange(N) / 100.0
    env = np.full(N, AU.db(-18))
    speaking = np.zeros(N, bool)
    for w in words: speaking[int(max(0, w['start'] - 0.15) * 100):int((w['end'] + 0.35) * 100)] = True
    env[~speaking] = AU.db(-11)
    env[int((words[-1]['end'] + 0.3) * 100):] = AU.db(-5)
    k = 25; env = np.convolve(env, np.ones(k) / k, 'same')
    fade = np.ones(N); fade[-140:] = np.linspace(1, 0, 140); fade[:40] *= np.linspace(0, 1, 40)
    vol = env * fade * 0.9 / peak(mus)
    for i in rdp(tt, vol, 0.004):
        mseg.add_keyframe(us(tt[i]), float(vol[i]))
    script.add_segment(mseg, 'Music')

    # SFX: pops, whooshes, thumps (same placement as audio.py)
    pops = [0.0, 1.44, 2.6, 2.96, 3.0, 4.6, 5.84, 6.32, 6.72, 8.5, 9.76, 10.4, 11.2, 13.92, 15.92,
            17.3, 18.16, 19.44, 20.16, 20.8, 21.6, 22.48, 23.6, 24.6, 26.24, 28.16, 29.12,
            30.35, 31.92, 33.12, 33.6, 34.9, 36.4, 36.9, 38.28, 39.68, 41.5, 41.84, 43.12, 43.92,
            45.05, 45.84, 46.4, 46.65, 46.9, 47.15, 48.25, 49.6, 50.0, 50.2, 50.6, 51.0]
    pop_files = []
    for v in range(6):
        p = os.path.join(MEDIA, 'SFX_pop_%d.wav' % (v + 1))
        x = AU.pop_sfx(freq=420 + v * 40, seed=v)
        x = np.vstack([x, np.zeros((int(0.06 * AU.SR), 2), np.float32)])
        wav(p, x); pop_files.append(p)
    thump = os.path.join(MEDIA, 'SFX_thump.wav'); wav(thump, AU.thump())
    sfx_tracks = []
    def sfx_track_for(start, end):
        for name_, busy in sfx_tracks:
            if all(end <= a or start >= b for a, b in busy):
                busy.append((start, end)); return name_
        name_ = 'SFX %d' % (len(sfx_tracks) + 1)
        script.add_track(cc.TrackType.audio, name_)
        sfx_tracks.append((name_, [(start, end)])); return name_
    def put(path, t, gain_db):
        mat = cc.AudioMaterial(path)
        d = mat.duration / US
        t = max(0.0, t)
        d = min(d, R.END - t)
        tr = sfx_track_for(t, t + d)
        script.add_segment(cc.AudioSegment(mat, cc.Timerange(us(t), us(d)), volume=round(AU.db(gain_db), 3)), tr)
    for i, t in enumerate(pops): put(pop_files[i % 6], t + 0.03, -14)
    for i, t in enumerate([4.55, 8.45, 17.25, 24.55, 30.3, 34.85, 41.15, 45.0, 48.2]):
        src = os.path.join(A, 'sfx_whoosh%d.mp3' % (i % 4 + 1)); dst = os.path.join(MEDIA, 'SFX_whoosh%d.mp3' % (i % 4 + 1))
        if not os.path.exists(dst): shutil.copy(src, dst)
        put(dst, t - 0.12, -13)
    for t in (6.32, 26.24, 41.15, 45.84, 49.6): put(thump, t + 0.05, -9)
    imp = os.path.join(MEDIA, 'SFX_impact3.mp3'); shutil.copy(os.path.join(A, 'sfx_impact3.mp3'), imp)
    put(imp, 45.84, -12)

    script.save()

    # --- portable paths + extra files CapCut reads
    p = os.path.join(DRAFT, 'draft_content.json')
    txt = open(p, encoding='utf-8').read().replace(MEDIA.replace('\\', '/'), TOKEN)
    open(p, 'w', encoding='utf-8').write(txt)
    shutil.copy(p, os.path.join(DRAFT, 'draft_info.json'))
    meta_p = os.path.join(DRAFT, 'draft_meta_info.json')
    meta = json.load(open(meta_p, encoding='utf-8'))
    meta.update(draft_name=NAME, draft_id=str(uuid.uuid4()).upper(), tm_duration=us(R.END), draft_cover='draft_cover.jpg')
    json.dump(meta, open(meta_p, 'w', encoding='utf-8'), ensure_ascii=False)
    final = os.path.join(HERE, 'exports', 'CentralBajaj_PulsarN160SS_Features_4K60.mp4')
    if os.path.exists(final):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '7.6', '-i', final, '-frames:v', '1', '-vf', 'scale=540:960',
                        os.path.join(DRAFT, 'draft_cover.jpg')], check=True)

    write_setup_scripts()
    n_tok = txt.count(TOKEN)
    leftovers = [l for l in txt.split('"') if l.startswith('/home/') or l.startswith('/tmp/')]
    print('layers', nlayers, 'keyframes', total_kf, 'media refs', n_tok, 'absolute paths left', len(leftovers))

    z = os.path.join(HERE, 'exports', NAME + '_CapCut.zip')
    with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as zf:
        for root, _, files in os.walk(DRAFT):
            for f in files:
                full = os.path.join(root, f)
                zf.write(full, os.path.join(NAME, os.path.relpath(full, DRAFT)))
    print('zip', z, round(os.path.getsize(z) / 1e6, 1), 'MB')

def write_setup_scripts():
    bat = r'''@echo off
REM Central Bajaj N160 SS - CapCut draft setup (Windows)
REM 1) Copy this whole folder into your CapCut drafts folder
REM    (CapCut > Settings > Drafts location, usually %LOCALAPPDATA%\CapCut\User Data\Projects\com.lveditor.draft)
REM 2) Double-click this file once. It points every layer to the media folder next to it.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup_paths.ps1"
echo Done. Restart CapCut and open the draft "CentralBajaj_N160SS".
pause
'''
    ps1 = r'''# Replaces the media placeholder in the draft with this folder's media path (forward slashes, UTF-8 without BOM)
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$media = ($here -replace '\\', '/') + '/media'
foreach ($f in @('draft_content.json', 'draft_info.json')) {
    $p = Join-Path $here $f
    if (Test-Path $p) {
        $t = [IO.File]::ReadAllText($p)
        $t = $t.Replace('__MEDIA_DIR__', $media)
        [IO.File]::WriteAllText($p, $t)
        Write-Host "updated $f"
    }
}
'''
    with open(os.path.join(DRAFT, 'setup_paths.ps1'), 'w', newline='\r\n') as f: f.write(ps1)
    with open(os.path.join(DRAFT, 'SETUP_WINDOWS.bat'), 'w', newline='\r\n') as f: f.write(bat)
    sh = '''#!/bin/bash
# Central Bajaj N160 SS - CapCut draft setup (Mac)
# 1) Copy this whole folder into your CapCut drafts folder
#    (CapCut > Settings > Drafts location, usually ~/Movies/CapCut/User Data/Projects/com.lveditor.draft)
# 2) Double-click this file once (or run: bash SETUP_MAC.command)
cd "$(dirname "$0")"
D="$(pwd)/media"
for f in draft_content.json draft_info.json; do
  [ -f "$f" ] && /usr/bin/perl -pi -e "s#__MEDIA_DIR__#$D#g" "$f"
done
echo 'Done. Restart CapCut and open the draft "CentralBajaj_N160SS".'
'''
    p = os.path.join(DRAFT, 'SETUP_MAC.command')
    with open(p, 'w', newline='\n') as f: f.write(sh)
    os.chmod(p, 0o755)
    readme = '''CENTRAL BAJAJ - PULSAR N160 SS : CapCut timeline
================================================
1. Copy the folder "CentralBajaj_N160SS" into CapCut's drafts folder
   (CapCut > Settings > Drafts location).
2. Run SETUP_WINDOWS.bat (Windows) or SETUP_MAC.command (Mac) inside it, once.
3. Restart CapCut. The draft "CentralBajaj_N160SS" appears in Projects.

If CapCut still shows "Media missing": click Relink / Link media and select the
"media" folder inside this draft folder - all files are there.

Timeline:  BG A / BG B       = paper background per scene (alternating tracks)
           A/B layer 01..nn = every label, sticker, card and photo, keyframed
           VO, Music (ducking keyframes), SFX 1..n
Canvas 1080x1920. Layer PNGs are 2160x3840, so export at 4K / 60 fps stays sharp.
'''
    open(os.path.join(DRAFT, 'README.txt'), 'w', newline='\r\n').write(readme)

if __name__ == '__main__':
    main()
