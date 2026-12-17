import { describe, expect, it } from 'vitest';
import { cameraAt, cleanDepth, focusOf, frameCount, modelSize, MOVES, overscan, project, renderSize } from './photo3d';

describe('3D photo', () => {
  it('first frame of push is the photo itself', () => {
    const c = cameraAt('push', 1, 0);
    for (const [u, v, d] of [[0.5, -0.3, 1], [-1, 1, 1.6], [0.2, 0.9, 1.3]]) {
      const p = project(u, v, d, c, 1.2, 1, 'push');
      expect(p.x).toBeCloseTo(u, 6);
      expect(p.y).toBeCloseTo(v, 6);
    }
  });

  it('slides: the focus plane stays put, near and far move opposite ways', () => {
    const c = cameraAt('left', 1, 1); // camera ends on the right
    expect(c.x).toBeGreaterThan(0);
    const focus = 1.3;
    const still = project(0.4, 0.1, focus, { ...c, z: 0 }, focus, 1, 'left');
    expect(still.x).toBeCloseTo(0.4, 6);
    const near = project(0.4, 0.1, 1, { ...c, z: 0 }, focus, 1, 'left');
    const far = project(0.4, 0.1, 1.6, { ...c, z: 0 }, focus, 1, 'left');
    expect(near.x).toBeLessThan(0.4);
    expect(far.x).toBeGreaterThan(0.4);
  });

  it('vertigo keeps the subject the same size while the background looms', () => {
    const focus = 1.2;
    const c = cameraAt('vertigo', 1, 1);
    expect(project(0.5, 0, focus, c, focus, 1, 'vertigo').x).toBeCloseTo(0.5, 6);
    expect(project(0.5, 0, 1.6, c, focus, 1, 'vertigo').x).toBeGreaterThan(0.52);
  });

  it('zoom hides the photo edges during the whole move', () => {
    for (const { id } of MOVES) {
      const depth = 0.8;
      const focus = 1.4;
      const z = overscan(id, 1.5, depth, focus);
      expect(z).toBeGreaterThanOrEqual(1);
      for (let i = 0; i <= 10; i++) {
        const c = cameraAt(id, 1.5, i / 10);
        for (const d of [1, 1 + depth]) {
          expect(project(1, 0, d, c, focus, z, id).x).toBeGreaterThanOrEqual(0.999);
          expect(project(-1, 0, d, c, focus, z, id).x).toBeLessThanOrEqual(-0.999);
          expect(project(0, 1, d, c, focus, z, id).y).toBeGreaterThanOrEqual(0.999);
          expect(project(0, -1, d, c, focus, z, id).y).toBeLessThanOrEqual(-0.999);
        }
      }
      if (id === 'push') expect(z).toBeLessThan(1.01);
      if (id === 'pull') expect(z).toBeGreaterThan(1.1);
    }
  });

  it('cleans the depth map: 0 – 1, near things grown, no cliffs', () => {
    const w = 20;
    const h = 10;
    const raw = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * w + x] = x >= 10 ? 50 : 3;
    raw[0] = 1e6; // one wild value
    const d = cleanDepth(raw, w, h, 2, 1);
    expect(Math.max(...d)).toBeLessThanOrEqual(1);
    expect(Math.min(...d)).toBeGreaterThanOrEqual(0);
    // The near half grew to the left by two pixels before softening.
    expect(d[5 * w + 8]).toBeGreaterThan(0.5);
    expect(d[5 * w + 2]).toBeLessThan(0.1);
    // Softened: no jump bigger than 0.5 between neighbours.
    for (let x = 1; x < w; x++) expect(Math.abs(d[5 * w + x] - d[5 * w + x - 1])).toBeLessThanOrEqual(0.5);
    expect(focusOf(d, 0.6)).toBeGreaterThanOrEqual(1);
  });

  it('sizes', () => {
    expect(modelSize(1080, 1920)).toEqual({ w: 294, h: 518 });
    expect(modelSize(4000, 3000)).toEqual({ w: 518, h: 392 });
    expect(renderSize(4000, 6000)).toEqual({ w: 1280, h: 1920 });
    expect(renderSize(1081, 1351)).toEqual({ w: 1082, h: 1352 });
    expect(frameCount(5, 30)).toBe(150);
  });
});

describe('3D clip on the timeline', () => {
  it('swaps the photo for the made video and back, same place and length', async () => {
    const { apply3d, remove3d } = await import('./photo3d');
    const p = {
      id: 'p', name: 'x', aspect: '9:16', fps: 30, bins: [], markers: [],
      tracks: [{ id: 't', kind: 'video', name: 'V', locked: false, hidden: false, muted: false }],
      media: [{ id: 'img', name: 'a.jpg', kind: 'image', path: '/a.jpg', url: '', duration: 5, width: 1080, height: 1350, fps: 30, hasAudio: false }],
      clips: [{ id: 'c', trackId: 't', mediaId: 'img', start: 2, in: 0, out: 4, speed: 1, transform: { x: 0, y: 0, scale: 1.2, rotation: 0, opacity: 1 }, volume: 1 }],
    } as unknown as import('./types').Project;
    const video = { id: 'v3d', name: 'a 3D.mp4', kind: 'video', path: '/a 3D.mp4', url: '', duration: 4, width: 1080, height: 1350, fps: 30, hasAudio: false } as import('./types').MediaItem;
    const three = apply3d(p, 'c', video, { source: 'img', move: 'push', amount: 1, depth: 0.6 });
    const c = three.clips[0];
    expect(c).toMatchObject({ mediaId: 'v3d', start: 2, in: 0, out: 4, photo3d: { source: 'img' } });
    expect(c.transform.scale).toBe(1.2);
    expect(three.media.map((m) => m.id)).toEqual(['img', 'v3d']);
    // Made again: the new video replaces the old one on the clip.
    const again = apply3d(three, 'c', { ...video, id: 'v3d2' }, { source: 'img', move: 'left', amount: 1.5, depth: 0.6 });
    expect(again.clips[0]).toMatchObject({ mediaId: 'v3d2', photo3d: { move: 'left' } });
    const back = remove3d(again, 'c');
    expect(back.clips[0]).toMatchObject({ mediaId: 'img', start: 2, in: 0, out: 4 });
    expect(back.clips[0].photo3d).toBeUndefined();
  });
});
