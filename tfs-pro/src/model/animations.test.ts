import { describe, expect, it } from 'vitest';
import { bakeAnim, setAnim } from './animations';
import { ease, interp, transformAt } from './keyframes';
import { Clip } from './types';

const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'c', trackId: 't', start: 10, in: 0, out: 4, speed: 1,
  transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, flip: false },
  volume: 1,
  text: { text: 'Hi', font: 'Inter', size: 0.08, color: '#fff', bold: true, align: 'center', background: null },
  ...over,
} as Clip);

describe('easing', () => {
  it('ends where it should and eases out', () => {
    for (const k of ['linear', 'out', 'in', 'inout', 'back'] as const) {
      expect(ease(k, 0)).toBeCloseTo(0);
      expect(ease(k, 1)).toBeCloseTo(1);
    }
    expect(ease('out', 0.5)).toBeGreaterThan(0.5);
    expect(ease('in', 0.5)).toBeLessThan(0.5);
    // Back overshoots past the end before settling.
    expect(Math.max(...[0.6, 0.7, 0.8, 0.9].map((p) => ease('back', p)))).toBeGreaterThan(1);
  });
  it('keyframes use their ease', () => {
    const v = interp([{ t: 0, v: 0, ease: 'out' }, { t: 1, v: 10 }], 0.5);
    expect(v).toBeGreaterThan(5);
  });
});

describe('animation presets', () => {
  it('pop in: starts small and invisible, settles at the normal size', () => {
    const c = bakeAnim(setAnim(clip(), 'in', 'pop', 0.4));
    expect(transformAt(c, 10).opacity).toBeCloseTo(0);
    expect(transformAt(c, 10).scale).toBeCloseTo(0.5);
    expect(transformAt(c, 10.5).scale).toBeCloseTo(1);
    expect(transformAt(c, 12).opacity).toBeCloseTo(1);
  });
  it('out animation sits at the end, also after a trim', () => {
    let c = setAnim(clip(), 'out', 'fade', 0.5);
    expect(transformAt(bakeAnim(c), 13.99).opacity).toBeLessThan(0.1);
    expect(transformAt(bakeAnim(c), 13.4).opacity).toBeCloseTo(1);
    c = { ...c, out: 2 };
    expect(transformAt(bakeAnim(c), 11.99).opacity).toBeLessThan(0.1);
    expect(transformAt(bakeAnim(c), 11.4).opacity).toBeCloseTo(1);
  });
  it('short clips share their length between in and out', () => {
    const c = bakeAnim(setAnim(setAnim(clip({ out: 0.4 }), 'in', 'fade', 0.4), 'out', 'fade', 0.4));
    expect(transformAt(c, 10.2).opacity).toBeCloseTo(1);
  });
  it('loop pulses between the normal value and the peak', () => {
    const c = bakeAnim(setAnim(clip(), 'loop', 'pulse', 1));
    expect(transformAt(c, 10.5).scale).toBeCloseTo(1.07);
    expect(transformAt(c, 11).scale).toBeCloseTo(1);
  });
  it('keeps the user keyframes between in and out', () => {
    const c = bakeAnim(setAnim(clip({ keyframes: { x: [{ t: 1, v: 0 }, { t: 3, v: 0.2 }] } }), 'in', 'slide-left', 0.4));
    expect(transformAt(c, 13).x).toBeCloseTo(0.2);
    expect(transformAt(c, 10).x).toBeGreaterThan(0.2);
  });
  it('removing the last preset clears anim', () => {
    expect(setAnim(setAnim(clip(), 'in', 'pop'), 'in', null).anim).toBeUndefined();
  });
});
