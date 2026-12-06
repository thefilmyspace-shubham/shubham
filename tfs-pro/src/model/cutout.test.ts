import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Cutout, MediaItem, newProject } from './types';
import { addMedia } from './timeline';
import { cutoutFile, cutoutIndex, cutoutStale, personLayer } from './cutout';
import { buildExport, MaskPainter } from './export';
import { ff, ffOut, hasFfmpeg, luma, render, S, settings } from './testkit';

/** Mask frames: the person is the left half before `switchAt` (source seconds), the right half after. */
function frames(dir: string, fps: number, count: number, switchAt: number) {
  mkdirSync(dir, { recursive: true });
  for (let k = 0; k < count; k++) {
    const left = k / fps < switchAt;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=54x96', '-vf', `format=rgba,geq=r=255:g=255:b=255:a='255*${left ? 'lt' : 'gte'}(X,W/2)'`, '-frames:v', '1', join(dir, cutoutFile(k))]);
  }
}

describe('cutout frames', () => {
  const cut: Cutout = { dir: 'x', fps: 10, from: 1, count: 21, w: 54, h: 96 };
  it('picks the nearest frame and holds the ends', () => {
    expect(cutoutIndex(cut, 1)).toBe(0);
    expect(cutoutIndex(cut, 1.26)).toBe(3);
    expect(cutoutIndex(cut, 0)).toBe(0);
    expect(cutoutIndex(cut, 9)).toBe(20);
    expect(cutoutIndex({ ...cut, count: 1 }, 5)).toBe(0);
  });
  it('knows when the clip was trimmed past the masks', () => {
    const c = { in: 1, out: 3, cutout: cut } as never;
    expect(cutoutStale(c, false)).toBe(false);
    expect(cutoutStale({ ...(c as object), out: 4 } as never, false)).toBe(true);
    expect(cutoutStale({ ...(c as object), out: 4 } as never, true)).toBe(false);
  });
  it('puts the person on a layer of their own, on top, and zooms a photo in 2.5D', () => {
    const media: MediaItem[] = [{ id: 'p', name: 'p', kind: 'image', path: '/p.jpg', url: '', duration: 3, width: 1080, height: 1920, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const id = r.project.clips[0].id;
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, cutout: { ...cut, count: 1, invert: true } })) };
    const out = personLayer(p, id, true);
    expect(out.clips.length).toBe(2);
    const bg = out.clips.find((c) => c.id === id)!;
    const person = out.clips.find((c) => c.id !== id)!;
    expect(bg.cutout).toBeUndefined();
    expect(person.cutout?.invert).toBe(false);
    expect(out.tracks[0].id).toBe(person.trackId);
    const end = (c: typeof bg) => c.keyframes!.scale!.at(-1)!.v;
    expect(end(person)).toBeGreaterThan(end(bg));
  });
});

describe.skipIf(!hasFfmpeg)('ffmpeg AI cutout', () => {
  it('cuts the clip with the mask of each moment (trimmed clip, frames by source time)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-cut-'));
    const file = join(dir, 'w.mp4');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=540x960:r=30:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    frames(join(dir, 'cut'), 10, 31, 2);
    const media: MediaItem[] = [{ id: 'w', name: 'w', kind: 'video', path: file, url: '', duration: 3, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const cutout: Cutout = { dir: join(dir, 'cut'), fps: 10, from: 0, count: 31, w: 54, h: 96 };
    // Starts at source 1 s: left half until 1 s on the timeline (source 2 s), then the right half.
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, in: 1, out: 3, cutout })) };
    const { out } = await render(p, dir);
    const L = 'crop=200:200:20:380,', R = 'crop=200:200:320:380,';
    expect(await luma(out, 0.5, L)).toBeGreaterThan(200);
    expect(await luma(out, 0.5, R)).toBeLessThan(40);
    expect(await luma(out, 1.6, L)).toBeLessThan(40);
    expect(await luma(out, 1.6, R)).toBeGreaterThan(200);
  }, 60000);
  it('photo: one mask, inverted shows everything but the person', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-cut2-'));
    const file = join(dir, 'w.png');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=540x960', '-frames:v', '1', file]);
    frames(join(dir, 'cut'), 1, 1, 1);
    const media: MediaItem[] = [{ id: 'w', name: 'w', kind: 'image', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const cutout: Cutout = { dir: join(dir, 'cut'), fps: 1, from: 0, count: 1, w: 54, h: 96, invert: true };
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, cutout })) };
    const { out } = await render(p, dir);
    expect(await luma(out, 1, 'crop=200:200:20:380,')).toBeLessThan(40);
    expect(await luma(out, 1, 'crop=200:200:320:380,')).toBeGreaterThan(200);
  }, 60000);
  it('a shape mask and the cutout together show only where both do', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-cut3-'));
    const file = join(dir, 'w.png');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=540x960', '-frames:v', '1', file]);
    frames(join(dir, 'cut'), 1, 1, 1);
    // The shape keeps the top half; the person is the left half: only the top-left quarter shows.
    const painter: MaskPainter = (_m, w, h) =>
      execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:d=0.04,format=gray,geq=lum='255*lt(Y,H/2)'`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']).toString('base64');
    const media: MediaItem[] = [{ id: 'w', name: 'w', kind: 'image', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const cutout: Cutout = { dir: join(dir, 'cut'), fps: 1, from: 0, count: 1, w: 54, h: 96 };
    const mask = { shape: 'linear' as const, x: 0, y: 0, w: 1, h: 1, rotation: 0, feather: 0, round: 0, invert: false };
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, cutout, mask })) };
    const job = buildExport(p, { ...settings, codec: 'ffv1' }, {}, painter);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.maskFiles.forEach((b64, i) => writeFileSync(join(dir, `m${i}.png`), Buffer.from(b64, 'base64')));
    const out = join(dir, `out.${job.extension}`);
    const res = await ff(['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], dir);
    expect(res.stderr).toBe('');
    expect(await luma(out, 1, 'crop=100:100:50:200,')).toBeGreaterThan(200);
    expect(await luma(out, 1, 'crop=100:100:380:200,')).toBeLessThan(40);
    expect(await luma(out, 1, 'crop=100:100:50:700,')).toBeLessThan(40);
  }, 60000);
});

describe('object cutout follows the object', () => {
  it('points at the middle of the mask, on the object itself', async () => {
    const { nextPoint } = await import('../lib/segment');
    // A 10 × 10 mask with a filled square at x 6..8, y 1..3.
    const a = new Uint8Array(100 * 4);
    for (let y = 1; y <= 3; y++) for (let x = 6; x <= 8; x++) a[(y * 10 + x) * 4 + 3] = 255;
    expect(nextPoint(a, 10, 10)).toEqual({ x: 0.75, y: 0.25 });
    // A "C" shape: its middle is empty, the point moves onto the C.
    const c = new Uint8Array(100 * 4);
    for (let y = 2; y <= 7; y++) for (let x = 2; x <= 7; x++) if (x === 2 || y === 2 || y === 7) c[(y * 10 + x) * 4 + 3] = 255;
    const p = nextPoint(c, 10, 10)!;
    expect(c[(Math.floor(p.y * 10) * 10 + Math.floor(p.x * 10)) * 4 + 3]).toBe(255);
    expect(nextPoint(new Uint8Array(400), 10, 10)).toBeNull();
  });
});
