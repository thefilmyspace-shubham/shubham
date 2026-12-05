import { describe, expect, it } from 'vitest';
import { CURVE_PRESETS, curvePieces, curvePos, normalized, speedAt, splitCurved, srcAt, timeAt } from './speedcurve';
import { Clip } from './types';
import { clipDuration } from './timeline';

const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'c', trackId: 't', start: 5, in: 2, out: 12, speed: 1, volume: 1, mediaId: 'm',
  transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1 },
  ...over,
} as Clip);
const hero = CURVE_PRESETS.find((c) => c.name === 'Hero')!;

describe('speed curves', () => {
  it('keeps the average at 1, so the clip length does not change', () => {
    for (const cv of CURVE_PRESETS) {
      expect(curvePos(cv, 1)).toBeCloseTo(1, 6);
      expect(normalized(cv).every((p) => p.v > 0)).toBe(true);
    }
    expect(clipDuration(clip({ curve: hero }))).toBe(10);
  });
  it('maps timeline to source and back', () => {
    const c = clip({ curve: hero, speed: 1.5 });
    expect(srcAt(c, c.start)).toBeCloseTo(2);
    expect(srcAt(c, c.start + clipDuration(c))).toBeCloseTo(12);
    for (const T of [5.3, 6, 7.7, 9.1, 11]) expect(timeAt(c, srcAt(c, T))).toBeCloseTo(T, 4);
    // Hero: slow in the middle, fast at the edges.
    const mid = c.start + clipDuration(c) * 0.55;
    expect(speedAt(c, mid)).toBeLessThan(0.5);
    expect(speedAt(c, c.start + 0.1)).toBeGreaterThan(1.5);
  });
  it('splitting keeps every frame where it was', () => {
    const c = clip({ curve: hero });
    const T = 9.3;
    const [l, r] = splitCurved(c, T);
    const L = { ...c, ...l };
    const R = { ...c, ...r };
    expect(clipDuration(L)).toBeCloseTo(T - c.start, 6);
    expect(clipDuration(R)).toBeCloseTo(c.start + 10 - T, 6);
    for (const t of [5.5, 7, 8.9]) expect(srcAt(L, t)).toBeCloseTo(srcAt(c, t), 3);
    for (const t of [9.5, 11, 14.5]) expect(srcAt(R, t)).toBeCloseTo(srcAt(c, t), 3);
  });
  it('pieces for export cover the whole clip', () => {
    const c = clip({ curve: hero, speed: 2 });
    const p = curvePieces(c, 24);
    expect(p[0]).toEqual({ src: 0, out: 0 });
    expect(p[24].src).toBeCloseTo(10);
    expect(p[24].out).toBeCloseTo(5);
  });
});
