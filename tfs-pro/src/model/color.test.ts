import { describe, expect, it } from 'vitest';
import { bakeGrade, cubeText, gradePixel, isGraded, NEUTRAL, parseCube, sampleLut } from './color';

const identityCube = (n: number) => {
  const lines = [`TITLE "id"`, `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push(`${r / (n - 1)} ${g / (n - 1)} ${b / (n - 1)}`);
  return lines.join('\r\n');
};

describe('color', () => {
  it('reads a .cube and samples it', () => {
    const l = parseCube(identityCube(5));
    expect(l.size).toBe(5);
    const [r, g, b] = sampleLut(l, 0.3, 0.62, 0.9);
    expect(r).toBeCloseTo(0.3);
    expect(g).toBeCloseTo(0.62);
    expect(b).toBeCloseTo(0.9);
  });
  it('explains a bad file', () => {
    expect(() => parseCube('hello')).toThrow(/LUT_3D_SIZE/);
    expect(() => parseCube('LUT_3D_SIZE 3\n0 0 0\n')).toThrow(/adhoora/);
    expect(() => parseCube('LUT_1D_SIZE 3\n')).toThrow(/1D/);
  });
  it('neutral grade changes nothing', () => {
    expect(isGraded(NEUTRAL)).toBe(false);
    expect(isGraded(undefined)).toBe(false);
    expect(isGraded({ ...NEUTRAL, contrast: 0.1 })).toBe(true);
    for (const v of [0, 0.25, 0.5, 0.8, 1]) {
      const [r, g, b] = gradePixel(NEUTRAL, undefined, v, v * 0.5, 1 - v);
      expect(r).toBeCloseTo(v, 5);
      expect(g).toBeCloseTo(v * 0.5, 5);
      expect(b).toBeCloseTo(1 - v, 5);
    }
  });
  it('adjustments move colours the right way', () => {
    const at = (patch: object, c: [number, number, number] = [0.5, 0.5, 0.5]) => gradePixel({ ...NEUTRAL, ...patch }, undefined, ...c);
    expect(at({ exposure: 1 })[0]).toBeGreaterThan(0.6);
    const warm = at({ temperature: 0.5 });
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(at({ contrast: 0.5 }, [0.8, 0.8, 0.8])[0]).toBeGreaterThan(0.8);
    expect(at({ shadows: 0.5 }, [0.1, 0.1, 0.1])[0]).toBeGreaterThan(0.15);
    const bw = at({ saturation: -1 }, [0.9, 0.2, 0.1]);
    expect(bw[0]).toBeCloseTo(bw[1], 5);
  });
  it('mixes the LUT by its amount', () => {
    // An "invert" LUT.
    const inv = parseCube('LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0\n');
    const lut = { path: 'x', name: 'x', amount: 0.5 };
    expect(gradePixel({ ...NEUTRAL, lut: { ...lut, amount: 1 } }, inv, 0.2, 0.2, 0.2)[0]).toBeCloseTo(0.8);
    expect(gradePixel({ ...NEUTRAL, lut }, inv, 0.2, 0.2, 0.2)[0]).toBeCloseTo(0.5);
  });
  it('bakes the grade into a LUT that round-trips through .cube text', () => {
    const g = { ...NEUTRAL, exposure: 0.5, saturation: 0.2 };
    const baked = bakeGrade(g);
    const again = parseCube(cubeText(baked));
    const want = gradePixel(g, undefined, 0.5, 0.25, 0.75);
    const got = sampleLut(again, 0.5, 0.25, 0.75);
    for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(want[i], 2);
  });
});
