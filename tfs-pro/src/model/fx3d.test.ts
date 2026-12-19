import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Clip, MediaItem, newProject, Project } from './types';
import { addMedia } from './timeline';
import { transformAt, uses3d } from './keyframes';
import { bakeAnim, setAnim } from './animations';
import { bake3d, clear3d, IN_3D, LOOP_3D, OUT_3D, set3dFx } from './fx3d';
import { ffOut, hasFfmpeg, render, S } from './testkit';

const clip = (): Clip => ({ id: 'c', trackId: 't', mediaId: 'm', start: 0, in: 0, out: 4, speed: 1, volume: 1, transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1 } } as Clip);

describe('3D effects (Motion Ninja style)', () => {
  it('Flip in starts edge-on and lands flat; the clip becomes a 3D layer', () => {
    const c = bake3d(set3dFx(clip(), 'in', 'flip', 0.6));
    expect(uses3d(c)).toBe(true);
    expect(transformAt(c, 0).ry).toBeCloseTo(-90);
    expect(transformAt(c, 0.6).ry).toBeCloseTo(0);
    expect(transformAt(c, 2).ry).toBeCloseTo(0);
  });
  it('out moves end at the clip end; strength scales them', () => {
    let c = set3dFx(set3dFx(clip(), 'out', 'away', 0.5), 'in', 'tumble', 0.5);
    expect(transformAt(bake3d(c), 4).z).toBeCloseTo(4);
    c = { ...c, fx3d: { ...c.fx3d, strength: 0.5 } };
    expect(transformAt(bake3d(c), 4).z).toBeCloseTo(2);
    expect(transformAt(bake3d(c), 0).rx).toBeCloseTo(-30);
  });
  it('Spin loop turns round and round at a steady speed; Rock swings back', () => {
    const s = bake3d(set3dFx(clip(), 'loop', 'spin', 1));
    expect(transformAt(s, 1).ry).toBeCloseTo(360, 0);
    expect(transformAt(s, 2.5).ry).toBeCloseTo(900, 0);
    const r = bake3d(set3dFx(clip(), 'loop', 'rock', 1));
    expect(transformAt(r, 0.5).rx).toBeCloseTo(14);
    expect(transformAt(r, 1).rx).toBeCloseTo(0);
  });
  it('works together with the 2D animations, and every preset bakes', () => {
    const c = bakeAnim(set3dFx(setAnim(clip(), 'in', 'fade', 0.5), 'in', 'flip', 0.5));
    expect(transformAt(c, 0).opacity).toBeCloseTo(0);
    expect(transformAt(c, 0).ry).toBeCloseTo(-90);
    for (const [slot, list] of [['in', IN_3D], ['out', OUT_3D], ['loop', LOOP_3D]] as const)
      for (const p of list) expect(uses3d(bake3d(set3dFx(clip(), slot, p.id)))).toBe(true);
  });
  it('“Saara 3D hatao” takes everything off', () => {
    const c = clear3d({ ...set3dFx(clip(), 'loop', 'sway'), transform: { ...clip().transform, rx: 10, d3: true } });
    expect(uses3d(c)).toBe(false);
    expect(c.fx3d).toBeUndefined();
  });
});

describe.skipIf(!hasFfmpeg)('ffmpeg 3D effects', () => {
  it('a Flip In renders: thin at the start, full width later', async () => {
    const W = 540, H = 960;
    const dir = mkdtempSync(join(tmpdir(), 'tfs-fx3d-'));
    const bg = join(dir, 'bg.mp4'), red = join(dir, 'red.png');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', bg]);
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=200x200', '-frames:v', '1', red]);
    const media: MediaItem[] = [
      { id: 'v', name: 'v', kind: 'video', path: bg, url: '', duration: 2, width: W, height: H, fps: 30, hasAudio: false },
      { id: 'r', name: 'r', kind: 'image', path: red, url: '', duration: 0, width: 200, height: 200, fps: 30, hasAudio: false },
    ];
    let p: Project = { ...newProject(), media };
    p = addMedia(p, media[0], 0, S).project;
    const r = addMedia(p, media[1], 0, S, 'tr_overlay');
    p = { ...r.project, clips: r.project.clips.map((c) => (c.id === r.clipId ? set3dFx({ ...c, out: 2, transform: { ...c.transform, scale: 0.5 } }, 'in', 'flip', 1) : c)) };
    const out = (await render(p, dir)).out;
    const width = async (at: number) => {
      const row = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', out, '-frames:v', '1', '-vf', `crop=${W}:2:0:${H / 2}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      return Array.from({ length: W }, (_, x) => row[x * 3]).filter((v) => v > 150).length;
    };
    const early = await width(0.04), late = await width(1.5);
    expect(late).toBeGreaterThan(250);
    expect(early).toBeLessThan(late * 0.35);
  }, 60000);
});
