import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cameraPath, Gray, followTrack, framePos, frameShift, matchTemplate, patchAt, pointAt, setTracking, simplify, stabilize, steady, trackFrames } from './tracking';
import { ASPECT_SIZE, MediaItem, newProject } from './types';
import { addMedia, addText } from './timeline';
import { valueAt } from './keyframes';
import { ffOut, hasFfmpeg, render, S } from './testkit';

/** Seeded noise, so the tests are the same every run. */
const rand = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Textured background with a textured 24 px square centred at (cx, cy). */
function frame(w: number, h: number, cx: number, cy: number, seed = 7): Gray {
  const bg = rand(seed);
  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = 60 + bg() * 40;
  const fg = rand(99);
  const sq = Array.from({ length: 24 * 24 }, () => 150 + fg() * 100);
  for (let j = 0; j < 24; j++)
    for (let i = 0; i < 24; i++) {
      const x = Math.round(cx - 12) + i;
      const y = Math.round(cy - 12) + j;
      if (x >= 0 && y >= 0 && x < w && y < h) data[y * w + x] = sq[j * 24 + i];
    }
  return { w, h, data };
}

describe('tracking', () => {
  it('finds a patch where it moved', () => {
    const a = frame(160, 120, 50, 40);
    const b = frame(160, 120, 58, 45);
    const t = patchAt(a, 50 - 12, 40 - 12, 24, 24);
    const m = matchTemplate(b, t, 50, 40, 16);
    expect(Math.abs(m.x - 58)).toBeLessThan(0.6);
    expect(Math.abs(m.y - 45)).toBeLessThan(0.6);
    expect(m.score).toBeGreaterThan(0.9);
  });

  it('follows a box along a curved path, frame by frame', async () => {
    const path = Array.from({ length: 40 }, (_, i) => ({ x: 30 + i * 2.5, y: 60 + Math.sin(i / 6) * 25 }));
    let i = 0;
    const run = await trackFrames(frame(200, 140, path[0].x, path[0].y), { cx: path[0].x, cy: path[0].y, w: 24, h: 24 }, () => {
      i++;
      return i < path.length ? frame(200, 140, path[i].x, path[i].y) : null;
    });
    expect(run.lostAt).toBeUndefined();
    expect(run.points).toHaveLength(path.length);
    // The square is drawn at whole pixels, so allow about one pixel.
    run.points.forEach((p, k) => {
      expect(Math.abs(p.x - Math.round(path[k].x))).toBeLessThan(1.1);
      expect(Math.abs(p.y - Math.round(path[k].y))).toBeLessThan(1.1);
    });
  });

  it('says when the box is lost', async () => {
    let i = 0;
    const bg = (): Gray => {
      const r = rand(3 + i);
      return { w: 120, h: 100, data: Float32Array.from({ length: 12000 }, () => r() * 255) };
    };
    const run = await trackFrames(frame(120, 100, 60, 50), { cx: 60, cy: 50, w: 24, h: 24 }, () => (++i < 5 ? bg() : null));
    expect(run.lostAt).toBe(1);
  });

  it('simplifies straight runs to their ends', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ t: i / 10, x: i * 0.01, y: 0.2 }));
    expect(simplify(pts, 0.001)).toHaveLength(2);
    const bend = [...pts, { t: 5, x: 0.49, y: 0.4 }];
    expect(simplify(bend, 0.001).length).toBeGreaterThan(2);
  });

  const setup = () => {
    const media: MediaItem[] = [{ id: 'v', name: 'v', kind: 'video', path: '/v.mp4', url: '', duration: 4, width: 1920, height: 1080, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    // The tracked point runs from the left third to the right third of the source over 4 s.
    const path = Array.from({ length: 41 }, (_, i) => ({ t: i / 10, x: 1 / 3 + (i / 40) / 3, y: 0.5 }));
    const p = setTracking(r.project, r.clipId, { x: 1 / 3, y: 0.5, w: 0.1, h: 0.1 }, 0, path);
    return { p, id: r.clipId, path, m: media[0] };
  };

  it('makes a text follow the tracked point', () => {
    const { p: p0, id, m } = setup();
    const t = addText(p0, 0, 'Naam');
    const p = followTrack(t.project, id, t.clipId);
    const text = p.clips.find((c) => c.id === t.clipId)!;
    const video = p.clips.find((c) => c.id === id)!;
    const { w: W, h: H } = ASPECT_SIZE[p.aspect];
    const x0 = valueAt(text, 'x', 0);
    // The track point of a frame (its middle) is where the text is when that frame starts (half a frame earlier).
    for (const T of [1, 2, 2.95]) {
      const want = framePos(video, m, W, H, T, pointAt(video.tracking!.path, T).x, 0.5).x - framePos(video, m, W, H, 0, 1 / 3, 0.5).x;
      expect(valueAt(text, 'x', T - 1 / 60) - x0).toBeCloseTo(want, 3);
    }
    // A straight track needs only a couple of keyframes.
    expect(text.keyframes!.x!.length).toBeLessThan(5);
    expect(valueAt(text, 'y', 2)).toBeCloseTo(0, 5);
  });

  it('stabilize keeps the tracked point where it was', () => {
    const { p: p0, id, m } = setup();
    const p = stabilize(p0, id, 1.1);
    const c = p.clips.find((x) => x.id === id)!;
    const { w: W, h: H } = ASPECT_SIZE[p.aspect];
    const start = framePos(c, m, W, H, 0, 1 / 3, 0.5);
    for (const T of [1, 2.5, 3.9]) {
      const q = pointAt(c.tracking!.path, T);
      const now = framePos(c, m, W, H, T, q.x, q.y);
      expect(now.x).toBeCloseTo(start.x, 3);
      expect(now.y).toBeCloseTo(start.y, 3);
    }
    expect(c.transform.scale).toBeCloseTo(1.1);
  });
});

describe.skipIf(!hasFfmpeg)('tracking real video frames', () => {
  it('tracks a moving logo through an encoded clip', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-trk-'));
    const file = join(dir, 'move.mp4');
    // A test pattern square sliding right and down over a noisy background, H.264 encoded (real compression).
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=320x180:r=30:d=2,geq=lum=random(1)*90+40:cb=128:cr=128', '-f', 'lavfi', '-i', 'testsrc=s=40x40:r=30:d=2',
      '-filter_complex', "[0:v][1:v]overlay=x='40+t*60':y='50+t*25'", '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', file]);
    const raw = await ffOut(['-loglevel', 'error', '-i', file, '-vf', 'format=gray', '-f', 'rawvideo', '-']);
    const W = 320;
    const H = 180;
    const frames: Gray[] = [];
    for (let o = 0; o + W * H <= raw.length; o += W * H) frames.push({ w: W, h: H, data: raw.subarray(o, o + W * H) });
    expect(frames.length).toBeGreaterThanOrEqual(59);
    let i = 0;
    const run = await trackFrames(frames[0], { cx: 60, cy: 70, w: 30, h: 30 }, () => frames[++i] ?? null);
    expect(run.lostAt).toBeUndefined();
    for (const k of [15, 30, 58]) {
      const t = k / 30;
      expect(Math.abs(run.points[k].x - (60 + Math.floor(t * 60 + 1e-9)))).toBeLessThan(1.5);
      expect(Math.abs(run.points[k].y - (70 + Math.floor(t * 25 + 1e-9)))).toBeLessThan(1.5);
    }
  }, 60000);

  it('measures camera shake through an encoded clip, without drift', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-shake-'));
    const file = join(dir, 'shake.mp4');
    // A blotchy scene filmed by a shaking hand that also pans; a square moves on its own over it.
    const sx = (t: string) => `(40+12*sin(2*PI*4*${t})+8*sin(2*PI*7*${t}+1)+${t}*15)`;
    const sy = (t: string) => `(40+10*sin(2*PI*5*${t}))`;
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=440x360:r=30:d=3,geq=lum=random(1)*255:cb=128:cr=128,gblur=sigma=2.5,eq=contrast=3', '-f', 'lavfi', '-i', 'testsrc=s=70x70:r=30:d=3',
      '-filter_complex', `[0:v]trim=end_frame=1,loop=89:1:0,setpts=N/30/TB[bg];[bg][1:v]overlay=x='150+t*40':y=150[o];[o]crop=320:240:x='${sx('t')}':y='${sy('t')}',format=yuv420p`, '-c:v', 'libx264', '-crf', '18', file]);
    const raw = await ffOut(['-loglevel', 'error', '-i', file, '-vf', 'format=gray', '-f', 'rawvideo', '-']);
    const W = 320, H = 240;
    const frames: Gray[] = [];
    for (let o = 0; o + W * H <= raw.length; o += W * H) frames.push({ w: W, h: H, data: raw.subarray(o, o + W * H) });
    expect(frames.length).toBeGreaterThanOrEqual(85);
    let k = 0;
    const path = await cameraPath(() => frames[k++] ?? null);
    const at = (f: (t: number) => number, i: number) => -(f(i / 30) - f(0));
    const fx = (t: number) => 12 * Math.sin(2 * Math.PI * 4 * t) + 8 * Math.sin(2 * Math.PI * 7 * t + 1) + t * 15;
    const fy = (t: number) => 10 * Math.sin(2 * Math.PI * 5 * t);
    let worst = 0;
    path.forEach((q, i) => (worst = Math.max(worst, Math.abs(q.x - at(fx, i)), Math.abs(q.y - at(fy, i)))));
    expect(worst).toBeLessThan(1.5);
    // The same clip, stabilized and exported: the picture stays (nearly) still from frame to frame.
    const media: MediaItem[] = [{ id: 'v', name: 'shake', kind: 'video', path: file, url: '', duration: 3, width: W, height: H, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), aspect: '9:16', media }, media[0], 0, S);
    const motion = path.map((q, i) => ({ t: (i + 0.5) / 30, x: 0.5 + q.x / W, y: 0.5 + q.y / H, r: q.r }));
    const { project, zoom } = steady(r.project, r.clipId, motion, { mode: 'lock', strength: 60 });
    expect(zoom).toBeGreaterThan(1.05);
    // Exported at 540 x 960: the picture fills the width, centred; its middle part is measured.
    const { out } = await render(project, dir);
    const ow = 200, oh = 150;
    const outRaw = await ffOut(['-loglevel', 'error', '-i', out, '-vf', `crop=400:300:70:330,scale=${ow}:${oh},format=gray`, '-f', 'rawvideo', '-']);
    const outFrames: Gray[] = [];
    for (let o = 0; o + ow * oh <= outRaw.length; o += ow * oh) outFrames.push({ w: ow, h: oh, data: outRaw.subarray(o, o + ow * oh) });
    let j = 0;
    const after = await cameraPath(() => outFrames[j++] ?? null);
    const moved = (p: { x: number; y: number }[]) => p.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0) / (p.length - 1);
    // Before: several pixels a frame (320 px wide). After (200 px wide, so x 0.625): a fraction of a pixel.
    expect(moved(path)).toBeGreaterThan(3);
    expect(moved(after)).toBeLessThan(0.5);
  }, 60000);
});

describe('camera shake', () => {
  /** A textured scene seen through a camera that moved by (ox, oy) and turned by r (radians). */
  const scene = (ox: number, oy: number, r = 0, person = 0) => {
    const W = 200, H = 150;
    const data = new Float32Array(W * H);
    const tex = (x: number, y: number) => 100 + 40 * Math.sin(x * 0.31) * Math.cos(y * 0.23) + 30 * Math.sin((x + y) * 0.11) + 20 * Math.cos(x * 0.07 - y * 0.19);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const dx = x - W / 2, dy = y - H / 2;
        // Turn about the centre, then shift: where this screen pixel was in the world.
        const wx = Math.cos(-r) * dx - Math.sin(-r) * dy - ox, wy = Math.sin(-r) * dx + Math.cos(-r) * dy - oy;
        data[y * W + x] = tex(wx, wy);
        // Something big moving on its own (a person) over part of the frame.
        if (person && Math.abs(x - 60 - person) < 18 && Math.abs(y - 75) < 40) data[y * W + x] = 200 + 50 * Math.sin(x * 0.9 + y);
      }
    return { w: W, h: H, data };
  };

  it('measures the shift and turn of the whole picture, ignoring a moving person', () => {
    const a = frameShift(scene(0, 0, 0, 1), scene(3, -2, 0, 9));
    expect(a.ok).toBe(true);
    expect(a.dx).toBeCloseTo(3, 0);
    expect(a.dy).toBeCloseTo(-2, 0);
    const b = frameShift(scene(0, 0, 0), scene(0, 0, 0.02));
    expect(b.r).toBeGreaterThan(0.012);
    expect(b.r).toBeLessThan(0.028);
    expect(Math.abs(b.dx)).toBeLessThan(0.8);
  });

  it('smooth stabilize keeps a pan but takes the shake out; lock holds the picture still', () => {
    const media: MediaItem[] = [{ id: 'v', name: 'v', kind: 'video', path: '/v.mp4', url: '', duration: 4, width: 1080, height: 1920, fps: 30, hasAudio: false }];
    const p0 = { ...newProject(), aspect: '9:16' as const };
    const r = addMedia({ ...p0, media }, media[0], 0, S);
    // A slow pan to the right with hand shake (a few px, 4-7 shakes a second).
    const motion = Array.from({ length: 120 }, (_, i) => {
      const t = i / 30;
      return { t, x: 0.5 + i * 0.0005 + 0.003 * Math.sin(2 * Math.PI * 4 * t) + 0.002 * Math.sin(2 * Math.PI * 7 * t + 1), y: 0.5 + 0.002 * Math.sin(2 * Math.PI * 5 * t) };
    });
    const { project, zoom } = steady(r.project, r.clipId, motion, { mode: 'smooth', strength: 60 });
    expect(zoom).toBeGreaterThan(1);
    expect(zoom).toBeLessThan(1.1);
    const c = project.clips.find((x) => x.id === r.clipId)!;
    const { w: W, h: H } = ASPECT_SIZE['9:16'];
    // Where the moving point ends up on screen: smooth from frame to frame, and still panning overall.
    const screen = motion.map((q) => framePos(c, media[0], W, H, q.t, q.x, q.y).x);
    const jerk = (v: number[]) => v.slice(2).reduce((a, x, i) => a + Math.abs(x - 2 * v[i + 1] + v[i]), 0) / (v.length - 2);
    const raw = motion.map((q) => q.x);
    expect(jerk(screen)).toBeLessThan(jerk(raw) * 0.4);
    const locked = steady(r.project, r.clipId, motion, { mode: 'lock', strength: 60 });
    const lc = locked.project.clips.find((x) => x.id === r.clipId)!;
    const held = motion.map((q) => framePos(lc, media[0], W, H, q.t, q.x, q.y).x);
    expect(Math.max(...held) - Math.min(...held)).toBeLessThan(0.006);
    expect(Math.abs(screen[screen.length - 1] - screen[0])).toBeGreaterThan(0.02);
  });
});
