import { describe, expect, it } from 'vitest';
import { camAt, camOverscan, defaultCamera, LENS, presetCamera, seen, setCam, toggleCamKey, viewOf, clearCamKeys, camKeyTimes } from './camera3d';
import { MOVES } from './photo3d';

const A = 9 / 16;

describe('3D photo camera (After Effects style)', () => {
  it('the start camera shows the photo exactly as it is', () => {
    const view = viewOf(camAt(defaultCamera(), 0), 1.3, true);
    for (const [u, v, d] of [[0.5, -0.3, 1], [-1, 1, 1.6], [0.2, 0.9, 1.3]]) {
      const p = seen(u, v, d, view, A);
      expect(p.x).toBeCloseTo(u, 6);
      expect(p.y).toBeCloseTo(v, 6);
    }
  });

  it('Position Z forward makes things bigger, and near things grow faster (parallax)', () => {
    const view = viewOf({ ...defaultCamera().base, z: 0.2 }, 1.3, true);
    const near = seen(0.5, 0, 1, view, A).x;
    const far = seen(0.5, 0, 1.6, view, A).x;
    expect(near).toBeGreaterThan(0.5 / 0.8 - 1e-6);
    expect(far).toBeLessThan(near);
  });

  it('Point of Interest keeps the subject centred while the camera moves sideways; off, it slides away', () => {
    const v = { ...defaultCamera().base, x: 0.15, y: -0.1 };
    const on = seen(0, 0, 1.3, viewOf(v, 1.3, true), A);
    expect(Math.abs(on.x)).toBeLessThan(1e-6);
    expect(Math.abs(on.y)).toBeLessThan(1e-6);
    const off = seen(0, 0, 1.3, viewOf(v, 1.3, false), A);
    expect(off.x).toBeLessThan(-0.1);
  });

  it('Pan turns right (scene moves left), Tilt looks up (scene moves down), Zoom in mm', () => {
    const b = defaultCamera().base;
    expect(seen(0, 0, 1.3, viewOf({ ...b, pan: 5 }, 1.3, false), A).x).toBeLessThan(0);
    expect(seen(0, 0, 1.3, viewOf({ ...b, tilt: 5 }, 1.3, false), A).y).toBeLessThan(0);
    expect(seen(0.4, 0, 1.3, viewOf({ ...b, zoom: LENS * 2 }, 1.3, false), A).x).toBeCloseTo(0.8, 6);
    const r = seen(0.5, 0, 1, viewOf({ ...b, roll: 90 }, 1.3, false), A);
    expect(Math.abs(r.x)).toBeLessThan(1e-6);
  });

  it('keyframes work like After Effects: stopwatch on, then changing a value adds a key', () => {
    let cam = defaultCamera();
    cam = setCam(cam, 'x', 1, 0.1); // no keys yet: the base changes
    expect(camAt(cam, 0).x).toBeCloseTo(0.1);
    cam = toggleCamKey(cam, 'x', 0); // key at 0 with 0.1
    cam = setCam(cam, 'x', 2, -0.1); // new key at 2
    expect(camAt(cam, 0).x).toBeCloseTo(0.1);
    expect(camAt(cam, 2).x).toBeCloseTo(-0.1);
    expect(camAt(cam, 1).x).toBeCloseTo(0, 6); // ease in-out: half way at the middle
    expect(camKeyTimes(cam)).toEqual([0, 2]);
    cam = toggleCamKey(cam, 'x', 2);
    cam = toggleCamKey(cam, 'x', 0); // last key gone: keeps its value
    expect(cam.keys).toBeUndefined();
    expect(camAt(cam, 5).x).toBeCloseTo(0.1);
    cam = setCam(toggleCamKey(cam, 'z', 0), 'z', 3, 0.2);
    expect(clearCamKeys(cam, 3).base.z).toBeCloseTo(0.2);
  });

  it('every quick preset becomes keyframes, and auto zoom hides the photo edges all the way', () => {
    for (const { id } of MOVES) {
      const cam = presetCamera(id, 1.5, 4, 1.4);
      expect(camKeyTimes(cam).length).toBeGreaterThanOrEqual(2);
      const depth = 0.8;
      const z = camOverscan(cam, 4, depth, 1.4, A);
      expect(z).toBeGreaterThanOrEqual(1);
      for (let i = 0; i <= 10; i++) {
        const view = viewOf(camAt(cam, (4 * i) / 10), 1.4, cam.poi);
        for (const d of [1, 1 + depth]) {
          expect(seen(1, 0, d, view, A, z).x).toBeGreaterThanOrEqual(0.995);
          expect(seen(-1, 0, d, view, A, z).x).toBeLessThanOrEqual(-0.995);
          expect(seen(0, 1, d, view, A, z).y).toBeGreaterThanOrEqual(0.995);
          expect(seen(0, -1, d, view, A, z).y).toBeLessThanOrEqual(-0.995);
        }
      }
    }
  });

  it('vertigo keeps the subject the same size while the background grows', () => {
    const cam = presetCamera('vertigo', 1, 3, 1.2);
    const at = (t: number, d: number) => seen(0.5, 0, d, viewOf(camAt(cam, t), 1.2, true), A).x;
    expect(at(3, 1.2)).toBeCloseTo(at(0, 1.2), 4);
    expect(at(3, 1.8)).toBeGreaterThan(at(0, 1.8) * 1.05);
  });
});
