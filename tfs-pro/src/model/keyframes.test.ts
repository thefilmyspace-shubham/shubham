import { describe, expect, it } from 'vitest';
import { Clip, defaultTransform } from './types';
import { ffExpr, keyAt, keyTimes, setValueAt, toggleKey, transformAt, valueAt } from './keyframes';

const clip = (o: Partial<Clip> = {}): Clip => ({
  id: 'c', trackId: 't', mediaId: 'm', start: 10, in: 2, out: 6, speed: 1, volume: 1, transform: defaultTransform(), ...o,
});

// Evaluate an FFmpeg expression in JS (only the functions ffExpr uses).
const evalFf = (e: string, t: number) =>
  Function('t', 'lt', 'iff', `return ${e.replace(/\bif\(/g, 'iff(')};`)(t, (a: number, b: number) => (a < b ? 1 : 0), (c: number, a: number, b: number) => (c ? a : b));

describe('keyframes', () => {
  it('toggle adds a keyframe with the current value, editing then animates', () => {
    let c = toggleKey(clip(), 'scale', 10);
    expect(c.keyframes?.scale).toEqual([{ t: 2, v: 1 }]);
    c = setValueAt(c, 'scale', 12, 2); // new keyframe at source 4
    expect(valueAt(c, 'scale', 11)).toBeCloseTo(1.5);
    expect(valueAt(c, 'scale', 9)).toBe(1); // held before the first
    expect(valueAt(c, 'scale', 14)).toBe(2); // held after the last
    expect(keyTimes(c)).toEqual([10, 12]);
    expect(keyAt(c, 'scale', 12.01)).toBe(1);
  });

  it('editing on a keyframe updates it; removing the last one keeps its value', () => {
    let c = toggleKey(clip(), 'opacity', 11);
    c = setValueAt(c, 'opacity', 11, 0.3);
    expect(c.keyframes?.opacity).toHaveLength(1);
    c = toggleKey(c, 'opacity', 11);
    expect(c.keyframes).toBeUndefined();
    expect(c.transform.opacity).toBe(0.3);
  });

  it('keeps keyframes on the source frames when the clip is moved or sped up', () => {
    let c = setValueAt(toggleKey(clip(), 'x', 10), 'x', 12, 0.5);
    c = { ...c, start: 20, speed: 2 };
    expect(keyTimes(c)).toEqual([20, 21]);
    expect(transformAt(c, 20.5).x).toBeCloseTo(0.25);
  });

  it('builds an FFmpeg expression that matches the preview', () => {
    let c = setValueAt(toggleKey(clip(), 'rotation', 10), 'rotation', 11, 90);
    c = setValueAt(c, 'rotation', 13, -30);
    const e = ffExpr(c, 'rotation', 't', 10);
    for (const T of [9, 10, 10.5, 11, 12, 13, 15]) expect(evalFf(e, T)).toBeCloseTo(valueAt(c, 'rotation', T));
    expect(ffExpr(clip(), 'opacity', 't')).toBe('1');
  });
});
