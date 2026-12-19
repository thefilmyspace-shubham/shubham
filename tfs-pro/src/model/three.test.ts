import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Clip, MediaItem, newProject, Project } from './types';
import { addMedia, addText } from './timeline';
import { setValueAt, toggleKey, transformAt } from './keyframes';
import { applyCamMove, CAM_MOVES, corners3d, framesExpr, layerBlur, layerDepth, ZOOM } from './three';
import { camAt, camKeyTimes, defaultCamera, setCam, toggleCamKey } from './camera3d';
import { ffOut, hasFfmpeg, render, S } from './testkit';

const W = 540, H = 960;
const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

describe('3D layer maths', () => {
  it('a flat layer at depth 0 is exactly the 2D layer', () => {
    const c = corners3d({ x: 0.1, y: -0.1, rotation: 0 }, 200, 100, W, H);
    expect(c[0].x).toBeCloseTo(W / 2 + 54 - 100);
    expect(c[0].y).toBeCloseTo(H / 2 - 96 - 50);
    expect(c[3].x).toBeCloseTo(W / 2 + 54 + 100);
  });
  it('twice as far away looks half as big; a 90° Y turn is edge-on', () => {
    const far = corners3d({ x: 0, y: 0, rotation: 0, z: ZOOM }, 200, 200, W, H);
    expect(far[1].x - far[0].x).toBeCloseTo(100);
    const edge = corners3d({ x: 0, y: 0, rotation: 0, ry: 90 }, 200, 200, W, H);
    expect(Math.abs(edge[1].x - edge[0].x)).toBeLessThan(1e-6);
  });
  it('a Y turn brings one side closer (bigger) and pushes the other away', () => {
    const c = corners3d({ x: 0, y: 0, rotation: 0, ry: 40 }, 300, 300, W, H);
    // Right side turns away (CSS rotateY): shorter than the left side.
    expect(c[3].y - c[1].y).toBeLessThan(c[2].y - c[0].y);
  });
  it('Z, X turn and Y turn are keyframes like the rest', () => {
    let c = { transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, d3: true }, start: 0, in: 0, out: 2, speed: 1 } as unknown as Clip;
    c = toggleKey(c, 'ry', 0);
    c = setValueAt(c, 'ry', 1, 60);
    expect(transformAt(c, 0.5).ry).toBeCloseTo(30);
    expect(transformAt(c, 0.5).z).toBe(0);
  });
});

describe('comp camera', () => {
  const t = { x: 0.1, y: -0.05, rotation: 10, z: 0.2, rx: 15, ry: -25 };
  it('the default camera is exactly the no-camera view', () => {
    const a = corners3d(t, 300, 200, W, H);
    const b = corners3d(t, 300, 200, W, H, defaultCamera().base, true);
    a.forEach((q, i) => { expect(b[i].x).toBeCloseTo(q.x, 6); expect(b[i].y).toBeCloseTo(q.y, 6); });
  });
  it('moving the camera forward (Z) makes layers bigger; 100 mm doubles them', () => {
    const flat = { x: 0, y: 0, rotation: 0 };
    const w0 = corners3d(flat, 200, 200, W, H)[1].x - corners3d(flat, 200, 200, W, H)[0].x;
    const fwd = corners3d(flat, 200, 200, W, H, { ...defaultCamera().base, z: 0.5 }, true);
    expect(fwd[1].x - fwd[0].x).toBeGreaterThan(w0 * 1.5);
    const tele = corners3d(flat, 200, 200, W, H, { ...defaultCamera().base, zoom: 100 }, true);
    expect(tele[1].x - tele[0].x).toBeCloseTo(w0 * 2, 6);
  });
  it('with Point of Interest the frame centre stays in the middle while the camera orbits', () => {
    const cam = { ...defaultCamera().base, x: 0.5, z: 0.2 };
    const c = corners3d({ x: 0, y: 0, rotation: 0 }, 2, 2, W, H, cam, true);
    expect((c[0].x + c[3].x) / 2).toBeCloseTo(W / 2, 2);
    const off = corners3d({ x: 0, y: 0, rotation: 0 }, 2, 2, W, H, cam, false);
    expect((off[0].x + off[3].x) / 2).toBeLessThan(W / 2 - 50);
  });
  it('writes per-frame values as short straight pieces that hit every frame', () => {
    const v = Array.from({ length: 61 }, (_, i) => 100 + 50 * Math.sin(i / 10));
    const e = framesExpr(v, 'F');
    const ev = (F: number) => Function('F', 'lt', 'if_', `return ${e.replace(/if\(/g, 'if_(')}`)(F, (a: number, b: number) => (a < b ? 1 : 0), (c: number, a: number, b: number) => (c ? a : b));
    for (let i = 0; i <= 60; i++) expect(Math.abs(ev(i) - v[i])).toBeLessThan(0.2);
    expect(framesExpr([5, 5, 5], 'F')).toBe('5');
  });
});

describe('camera moves, focus blur, depth', () => {
  it('every move makes keyframes from the playhead for the chosen length', () => {
    for (const { id } of CAM_MOVES) {
      const cam = applyCamMove(defaultCamera(), id, 1, 2, W, H);
      const times = camKeyTimes(cam);
      expect(times[0]).toBeCloseTo(1);
      expect(times[times.length - 1]).toBeCloseTo(3);
      expect(JSON.stringify(camAt(cam, 3))).not.toBe(JSON.stringify(camAt(cam, 1)));
    }
  });
  it('orbit keeps the same distance from the frame centre all the way round', () => {
    const cam = applyCamMove(defaultCamera(), 'orbitR', 0, 2, W, H);
    for (const t of [0, 0.5, 1, 1.5, 2]) {
      const v = camAt(cam, t);
      expect(Math.hypot(v.x * W, -ZOOM * W + v.z * W)).toBeCloseTo(ZOOM * W, 0);
    }
    expect(camAt(cam, 2).x).toBeGreaterThan(0.3);
  });
  it('focus blur: sharp at the focus distance, softer in front and behind, off at 0', () => {
    const cam = { ...defaultCamera().base, blur: 100 };
    const at = (z: number) => layerBlur({ x: 0, y: 0, rotation: 0, z }, cam, true, W, H);
    expect(at(0)).toBeCloseTo(0, 6);
    expect(at(1)).toBeGreaterThan(3);
    expect(at(-0.6)).toBeGreaterThan(3);
    expect(layerBlur({ x: 0, y: 0, rotation: 0, z: 1 }, defaultCamera().base, true, W, H)).toBe(0);
    expect(layerDepth({ x: 0, y: 0, rotation: 0, z: 0.5 }, undefined, true, W, H)).toBeCloseTo((ZOOM + 0.5) * W, 3);
  });
});

describe.skipIf(!hasFfmpeg)('ffmpeg 3D layer', () => {
  /** Bounding box of the reddish pixels of a frame. */
  async function redBox(file: string, at: number) {
    const px = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    let [x0, y0, x1, y1] = [W, H, -1, -1];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3;
        if (px[i] > 150 && px[i + 1] < 90 && px[i + 2] < 90) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
    return { x0, y0, x1, y1, rows: (y: number) => { let a = -1, b = -1; for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (px[i] > 150 && px[i + 1] < 90 && px[i + 2] < 90) { if (a < 0) a = x; b = x; } } return [a, b]; } };
  }

  it('renders a turned, pushed-back layer where the camera maths says, and animates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-3d-'));
    const bg = join(dir, 'bg.mp4');
    const red = join(dir, 'red.png');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', bg]);
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=200x200', '-frames:v', '1', red]);
    const media: MediaItem[] = [
      { id: 'v', name: 'v', kind: 'video', path: bg, url: '', duration: 2, width: W, height: H, fps: 30, hasAudio: false },
      { id: 'i', name: 'i', kind: 'image', path: red, url: '', duration: 0, width: 200, height: 200, fps: 30, hasAudio: false },
    ];
    let p: Project = { ...newProject(), media };
    p = addMedia(p, media[0], 0, S).project;
    const r = addMedia(p, media[1], 0, S, 'tr_overlay');
    const set = (q: Project, id: string, f: (c: Clip) => Clip) => ({ ...q, clips: q.clips.map((c) => (c.id === id ? f(c) : c)) });
    p = set(r.project, r.clipId, (c) => {
      let k: Clip = { ...c, out: 2, transform: { ...c.transform, scale: 0.5, x: 0.1, d3: true, ry: 50, z: 0.3 } };
      // X turn animates from 0 to 30° over the clip.
      k = toggleKey(setValueAt(k, 'rx', 0, 0), 'rx', 0);
      k = setValueAt(k, 'rx', 1.5, 30);
      return k;
    });
    // A 3D text layer renders too.
    const t = addText(p, 0, 'Teen D');
    p = set(t.project, t.clipId, (c) => ({ ...c, transform: { ...c.transform, d3: true, ry: -30, z: -0.1, y: 0.3 } }));
    const out = (await render(p, dir)).out;

    // Frame 0: X turn 0. The red square is 270 px wide at scale 0.5 (fit 540 × 0.5).
    const c0 = corners3d({ x: 0.1, y: 0, rotation: 0, ry: 50, z: 0.3 }, 270, 270, W, H);
    const b = await redBox(out, 0);
    expect(Math.abs(b.x0 - Math.min(c0[0].x, c0[2].x))).toBeLessThan(4);
    expect(Math.abs(b.x1 - Math.max(c0[1].x, c0[3].x))).toBeLessThan(4);
    expect(Math.abs(b.y0 - Math.min(c0[0].y, c0[1].y))).toBeLessThan(4);
    expect(Math.abs(b.y1 - Math.max(c0[2].y, c0[3].y))).toBeLessThan(4);
    // Perspective: the near (left) edge is taller than the far (right) edge.
    const left = c0[2].y - c0[0].y, right = c0[3].y - c0[1].y;
    expect(left).toBeGreaterThan(right * 1.2);

    // Later the X turn changes the shape.
    const b2 = await redBox(out, 1.5);
    expect(Math.abs(b2.y1 - b2.y0 - (b.y1 - b.y0))).toBeGreaterThan(8);

    // The comp camera: a dolly in plus a pan over the clip, the layer follows the camera maths frame by frame.
    let cam = toggleCamKey(toggleCamKey(defaultCamera(), 'z', 0), 'pan', 0);
    cam = setCam(setCam(cam, 'z', 2, 0.4), 'pan', 2, 8);
    const pc = { ...p, camera: cam, clips: p.clips.filter((c) => !c.text) };
    const dir2 = mkdtempSync(join(tmpdir(), 'tfs-3dc-'));
    const out2 = (await render(pc, dir2)).out;
    for (const at of [0, 1, 1.9]) {
      const clip = pc.clips.find((c) => c.id === r.clipId)!;
      const tt = transformAt(clip, at);
      const cv = corners3d(tt, 270, 270, W, H, { ...defaultCamera().base, z: 0.4 * ease(at / 2), pan: 8 * ease(at / 2) }, true);
      const q = await redBox(out2, at);
      expect(Math.abs(q.x0 - Math.min(cv[0].x, cv[2].x))).toBeLessThan(4);
      expect(Math.abs(q.x1 - Math.max(cv[1].x, cv[3].x))).toBeLessThan(4);
      expect(Math.abs(q.y0 - Math.min(cv[0].y, cv[1].y))).toBeLessThan(4);
      expect(Math.abs(q.y1 - Math.max(cv[2].y, cv[3].y))).toBeLessThan(4);
    }
  }, 120000);

  it('draws 3D layers far-to-near (the order changes when they swap depth) and blurs out of focus', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-3ds-'));
    const bg = join(dir, 'bg.mp4'), red = join(dir, 'red.png'), blue = join(dir, 'blue.png');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', bg]);
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=200x200', '-frames:v', '1', red]);
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=200x200', '-frames:v', '1', blue]);
    const media: MediaItem[] = [
      { id: 'v', name: 'v', kind: 'video', path: bg, url: '', duration: 2, width: W, height: H, fps: 30, hasAudio: false },
      { id: 'r', name: 'r', kind: 'image', path: red, url: '', duration: 0, width: 200, height: 200, fps: 30, hasAudio: false },
      { id: 'b', name: 'b', kind: 'image', path: blue, url: '', duration: 0, width: 200, height: 200, fps: 30, hasAudio: false },
    ];
    let p: Project = { ...newProject(), media };
    p = addMedia(p, media[0], 0, S).project;
    const r = addMedia(p, media[1], 0, S, 'tr_overlay');
    const b = addMedia(r.project, media[2], 0, S, 'tr_overlay');
    const set = (q: Project, id: string, f: (c: Clip) => Clip) => ({ ...q, clips: q.clips.map((c) => (c.id === id ? f(c) : c)) });
    // Red sits at z = 0. Blue is on the track above but starts far behind (z 0.5) and comes in front (z -0.3) after 1 s.
    p = set(b.project, r.clipId, (c) => ({ ...c, out: 2, transform: { ...c.transform, scale: 0.5, d3: true } }));
    p = set(p, b.clipId, (c) => {
      let k: Clip = { ...c, out: 2, transform: { ...c.transform, scale: 0.5, x: 0.15, d3: true, z: 0.5 } };
      k = toggleKey(k, 'z', 0);
      k = setValueAt(k, 'z', 0.95, 0.5);
      return { ...k, keyframes: { ...k.keyframes, z: [...k.keyframes!.z!, { t: 1.05, v: -0.3, ease: 'hold' as const }] } };
    });
    expect(p.tracks.findIndex((t) => t.id === p.clips.find((c) => c.id === b.clipId)!.trackId)).toBeLessThanOrEqual(
      p.tracks.findIndex((t) => t.id === p.clips.find((c) => c.id === r.clipId)!.trackId));
    const out = (await render(p, dir)).out;
    const px = async (at: number, x: number, y: number) => {
      const raw = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', out, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      return [...raw];
    };
    // The overlap: just right of the centre.
    const ox = Math.round(W / 2 + 0.1 * W), oy = Math.round(H / 2);
    const early = await px(0.3, ox, oy);
    expect(early[0]).toBeGreaterThan(150); // red is nearer: on top, although blue's track is above
    const late = await px(1.6, ox, oy);
    expect(late[2]).toBeGreaterThan(150); // blue came in front

    // Focus blur: the same red square, camera focused far away: its edge is soft.
    const cam = setCam(defaultCamera(), 'blur', 0, 150);
    const pb = { ...p, camera: setCam(cam, 'focus', 0, ZOOM * 3), clips: p.clips.filter((c) => c.id !== b.clipId) };
    const dir2 = mkdtempSync(join(tmpdir(), 'tfs-3db-'));
    const out2 = (await render(pb, dir2)).out;
    const row = await ffOut(['-loglevel', 'error', '-ss', '0.5', '-i', out2, '-frames:v', '1', '-vf', `crop=${W}:2:0:${H / 2}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const reds = Array.from({ length: W }, (_, x) => row[x * 3]);
    const mid = reds.filter((v) => v > 40 && v < 200).length; // pixels part-way between black and red
    expect(mid).toBeGreaterThan(8);
  }, 120000);
});
