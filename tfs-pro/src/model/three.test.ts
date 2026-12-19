import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Clip, MediaItem, newProject, Project } from './types';
import { addMedia, addText } from './timeline';
import { setValueAt, toggleKey, transformAt } from './keyframes';
import { corners3d, framesExpr, ZOOM } from './three';
import { defaultCamera, setCam, toggleCamKey } from './camera3d';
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
});
