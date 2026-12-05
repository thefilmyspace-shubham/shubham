import { describe, expect, it } from 'vitest';
import { Clip, defaultTransform } from './types';
import { duckKeyframes, speechRanges } from './ducking';

const clip = (over: Partial<Clip>): Clip => ({
  id: 'c', trackId: 't', mediaId: 'm', start: 0, in: 0, out: 10, speed: 1, volume: 1, transform: defaultTransform(), ...over,
});

/** Peaks at 20 per second: loud (speech) between `from` and `to` seconds, quiet elsewhere. */
function peaks(secs: number, loud: [number, number][]): Uint8Array {
  const a = new Uint8Array(secs * 20);
  for (let i = 0; i < a.length; i++) {
    const t = i / 20;
    a[i] = loud.some(([f, e]) => t >= f && t < e) ? 120 : 2;
  }
  return a;
}

describe('auto ducking', () => {
  it('finds speech and ignores short pauses and clicks', () => {
    const vo = clip({ id: 'vo', start: 2, out: 8 });
    // V.O. source: talks 1-3 s, a 0.3 s breath, then 3.3-4 s; a 0.1 s click at 5 s.
    const ranges = speechRanges(0, 12, [{ clip: vo, peaks: peaks(8, [[1, 3], [3.3, 4], [5, 5.1]]), perSec: 20 }]);
    expect(ranges).toHaveLength(1);
    const [a, b] = ranges[0];
    expect(a).toBeCloseTo(3, 1);
    expect(b).toBeCloseTo(6, 1);
  });

  it('a muted voice clip does not duck', () => {
    const vo = clip({ id: 'vo', volume: 0 });
    expect(speechRanges(0, 10, [{ clip: vo, peaks: peaks(10, [[1, 5]]), perSec: 20 }])).toEqual([]);
  });

  it('makes fade-down / fade-up volume keys in source time', () => {
    const music = clip({ id: 'mu', start: 10, in: 5, out: 65, volume: 0.8 });
    const keys = duckKeyframes(music, [[12, 15]], -12);
    const low = 0.8 * Math.pow(10, -12 / 20);
    expect(keys.map((k) => +k.t.toFixed(2))).toEqual([6.75, 7, 10, 10.5]);
    expect(keys[0].v).toBeCloseTo(0.8);
    expect(keys[1].v).toBeCloseTo(low);
    expect(keys[2].v).toBeCloseTo(low);
    expect(keys[3].v).toBeCloseTo(0.8);
  });

  it('back-to-back speech stays down instead of pumping', () => {
    const music = clip({ id: 'mu' });
    const keys = duckKeyframes(music, [[1, 2], [2.3, 3]], -12);
    // The fade-up of the first and the fade-down of the second overlap: no key goes back to full in between.
    const between = keys.filter((k) => k.t > 2 && k.t < 2.3);
    expect(between.every((k) => k.v < 0.5)).toBe(true);
  });
});
