import { describe, expect, it } from 'vitest';
import { fit, Ink, inkOf, inkScore, luminance } from './fontmatch';

/** A grey picture with dark boxes (x, y, w, h). */
function pic(w: number, h: number, boxes: number[][], ink = 20, bg = 230) {
  const rgba = new Uint8ClampedArray(w * h * 4).fill(bg);
  for (const [bx, by, bw, bh] of boxes)
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) rgba.fill(ink, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return luminance(rgba, w, h);
}

describe('font finder', () => {
  it('finds the ink on light or dark backgrounds and crops to it', () => {
    const dark = inkOf(pic(100, 50, [[10, 10, 30, 20]]), 100, 50)!;
    expect([dark.w, dark.h]).toEqual([30, 20]);
    const light = inkOf(pic(100, 50, [[20, 5, 10, 40]], 250, 10), 100, 50)!;
    expect([light.w, light.h]).toEqual([10, 40]);
    expect(inkOf(pic(40, 40, []), 40, 40)).toBeNull();
  });
  it('fits ink into a box by coverage', () => {
    const ink: Ink = { mask: new Uint8Array([1, 1, 0, 0]), w: 4, h: 1 };
    expect([...fit(ink, 2, 1)]).toEqual([1, 0]);
  });
  it('scores the same shape at another size above a different shape', () => {
    // "Two strokes" at two sizes, and a single wide block of the same width.
    const target = inkOf(pic(120, 60, [[10, 10, 10, 40], [40, 10, 10, 40]]), 120, 60)!;
    const sameBig = inkOf(pic(240, 120, [[20, 20, 20, 80], [80, 20, 20, 80]]), 240, 120)!;
    const block = inkOf(pic(120, 60, [[10, 10, 40, 40]]), 120, 60)!;
    const thin = inkOf(pic(120, 60, [[10, 10, 3, 40], [47, 10, 3, 40]]), 120, 60)!;
    const s = inkScore(target, sameBig);
    expect(s).toBeGreaterThan(0.9);
    expect(s).toBeGreaterThan(inkScore(target, block) + 0.2);
    expect(s).toBeGreaterThan(inkScore(target, thin) + 0.2);
  });
});
