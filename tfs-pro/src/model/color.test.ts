import { describe, expect, it } from 'vitest';
import {
  autoBalance, bakeGrade, compileGrade, cubeText, curveFn, fromYcc, gradePixel, gradeSize, hueColor, hueOf, isGraded, labToRgb, NEUTRAL,
  NEUTRAL_WHEELS, newNode, parseCube, qualifierFor, qualMatte, rgbToLab, sampleLut, skinness, statsOf, toYcc,
} from './color';
import { ColorGrade } from './types';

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

  describe('Color page tools', () => {
    const G = (patch: Partial<ColorGrade>): ColorGrade => ({ ...NEUTRAL, ...patch });
    const near = (a: number[], b: number[], d = 1e-3) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(d));

    it('luma / chroma and Lab round-trip, hue 0 is red', () => {
      near(fromYcc(...toYcc(0.2, 0.7, 0.4)), [0.2, 0.7, 0.4], 1e-6);
      near(labToRgb(...rgbToLab(0.8, 0.3, 0.1)), [0.8, 0.3, 0.1], 1e-4);
      const red = toYcc(1, 0, 0);
      expect(hueOf(red[1], red[2])).toBeCloseTo(0, 5);
      const yel = toYcc(1, 1, 0), grn = toYcc(0, 1, 0), blu = toYcc(0, 0, 1);
      expect(hueOf(yel[1], yel[2])).toBeLessThan(hueOf(grn[1], grn[2]));
      expect(hueOf(grn[1], grn[2])).toBeLessThan(hueOf(blu[1], blu[2]));
      const c = hueColor(0);
      expect(c[0]).toBeGreaterThan(c[1]);
    });

    it('untouched wheels, curves and qualifier change nothing', () => {
      const g = G({
        wheels: NEUTRAL_WHEELS,
        curves: { y: [[0, 0], [1, 1]], hueSat: [[0.2, 0.5], [0.6, 0.5]], lumSat: [[0.5, 0.5]] },
        qual: { ...qualifierFor(0.8, 0.4, 0.2), hueShift: 0, satAdj: 0, expAdj: 0 },
        nodes: [{ ...newNode('Look'), off: false }],
      });
      expect(isGraded(g)).toBe(false);
      for (const c of [[0.1, 0.2, 0.3], [0.8, 0.4, 0.2], [0.5, 0.5, 0.5]] as [number, number, number][]) near(gradePixel(g, undefined, ...c), c, 2e-3);
    });

    it('wheels: lift raises blacks, gain warms whites, gamma lifts mids, offset moves all', () => {
      const w = (k: 'lift' | 'gamma' | 'gain' | 'offset', x: number, y: number, m: number) => G({ wheels: { ...NEUTRAL_WHEELS, [k]: { x, y, m } } });
      expect(gradePixel(w('lift', 0, 0, 0.4), undefined, 0, 0, 0)[0]).toBeGreaterThan(0.05);
      expect(gradePixel(w('lift', 0, 0, 0.4), undefined, 1, 1, 1)[0]).toBeCloseTo(1, 3);
      // Push the gain wheel towards red (hue 0): whites turn red-ish, blacks stay.
      const [rx, ry] = [Math.cos(Math.atan2(toYcc(1, 0, 0)[2], toYcc(1, 0, 0)[1])), Math.sin(Math.atan2(toYcc(1, 0, 0)[2], toYcc(1, 0, 0)[1]))];
      const hot = gradePixel(w('gain', rx * 0.5, ry * 0.5, 0), undefined, 0.8, 0.8, 0.8);
      expect(hot[0]).toBeGreaterThan(hot[2] + 0.05);
      near(gradePixel(w('gain', rx * 0.5, ry * 0.5, 0), undefined, 0, 0, 0), [0, 0, 0], 1e-3);
      expect(gradePixel(w('gamma', 0, 0, 0.5), undefined, 0.4, 0.4, 0.4)[0]).toBeGreaterThan(0.45);
      expect(gradePixel(w('offset', 0, 0, -0.5), undefined, 0.5, 0.5, 0.5)[0]).toBeLessThan(0.45);
    });

    it('curves: an S curve adds contrast, red curve only moves red', () => {
      const s = G({ curves: { y: [[0, 0], [0.25, 0.18], [0.75, 0.82], [1, 1]] } });
      expect(gradePixel(s, undefined, 0.25, 0.25, 0.25)[0]).toBeLessThan(0.2);
      expect(gradePixel(s, undefined, 0.75, 0.75, 0.75)[0]).toBeGreaterThan(0.8);
      const r = gradePixel(G({ curves: { r: [[0, 0], [0.5, 0.7], [1, 1]] } }), undefined, 0.5, 0.5, 0.5);
      expect(r[0]).toBeCloseTo(0.7, 2);
      expect(r[1]).toBeCloseTo(0.5, 3);
      // Monotone: never overshoots between points.
      const f = curveFn([[0, 0], [0.4, 0.9], [0.5, 0.92], [1, 1]], 'line');
      for (let x = 0; x <= 1; x += 0.01) expect(f(x)).toBeLessThanOrEqual(1.0001);
    });

    it('hue curves: desaturate only blues, rotate only reds', () => {
      const blueHue = hueOf(toYcc(0.1, 0.2, 0.8)[1], toYcc(0.1, 0.2, 0.8)[2]);
      const g = G({ curves: { hueSat: [[blueHue, 0], [(blueHue + 0.5) % 1, 0.5]] } });
      const blue = gradePixel(g, undefined, 0.1, 0.2, 0.8);
      const bc = toYcc(...blue);
      expect(Math.hypot(bc[1], bc[2])).toBeLessThan(0.08);
      const orange = gradePixel(g, undefined, 0.9, 0.5, 0.2);
      expect(orange[0] - orange[2]).toBeGreaterThan(0.5);
      const ls = gradePixel(G({ curves: { lumSat: [[0, 0], [1, 0]] } }), undefined, 0.9, 0.5, 0.2);
      expect(Math.abs(ls[0] - ls[2])).toBeLessThan(0.01);
    });

    it('qualifier: picks the orange, changes only it, highlight shows the selection', () => {
      const q = { ...qualifierFor(0.9, 0.5, 0.15), satAdj: -1, hueShift: 0, expAdj: 0 };
      expect(qualMatte(q, 0.9, 0.5, 0.15)).toBeGreaterThan(0.95);
      expect(qualMatte(q, 0.15, 0.4, 0.9)).toBeLessThan(0.01);
      const g = G({ qual: q });
      const o = gradePixel(g, undefined, 0.9, 0.5, 0.15);
      expect(Math.abs(o[0] - o[2])).toBeLessThan(0.05);
      near(gradePixel(g, undefined, 0.15, 0.4, 0.9), [0.15, 0.4, 0.9], 1e-3);
      expect(gradeSize(g)).toBe(49);
      const hl = compileGrade(g, undefined, { highlight: 1 });
      const grey = hl(0.15, 0.4, 0.9);
      expect(Math.abs(grey[0] - grey[2])).toBeLessThan(1e-6);
      const kept = hl(0.9, 0.5, 0.15);
      expect(kept[0] - kept[2]).toBeGreaterThan(0.5);
    });

    it('nodes run in order and can be switched off', () => {
      const n = { ...newNode('Warm'), temperature: 0.6 };
      const on = gradePixel(G({ nodes: [n] }), undefined, 0.5, 0.5, 0.5);
      expect(on[0]).toBeGreaterThan(on[2] + 0.03);
      near(gradePixel(G({ nodes: [{ ...n, off: true }] }), undefined, 0.5, 0.5, 0.5), [0.5, 0.5, 0.5], 1e-3);
      // The picker sees the colour arriving at node 2 (after node 1's exposure).
      const g = G({ exposure: 1, nodes: [n] });
      const atNode2 = compileGrade(g, undefined, { until: 2 })(0.4, 0.4, 0.4);
      expect(atNode2[0]).toBeGreaterThan(0.5);
    });

    it('Color Match moves the clip towards the reference, skin protection holds skin', () => {
      const px = (rgb: number[], n = 64) => {
        const a = new Uint8ClampedArray(n * 4);
        for (let i = 0; i < n; i++) a.set([...rgb.map((v, c) => Math.round(v * 255 + ((i % 8) - 4) * (c + 1))), 255], i * 4);
        return a;
      };
      const from = statsOf(px([0.4, 0.5, 0.6]));
      const to = statsOf(px([0.7, 0.5, 0.3]));
      expect(to.m[2]).toBeGreaterThan(from.m[2]);
      const g = G({ match: { ref: 'warm.jpg', from, to, strength: 1, skin: false } });
      // Towards the warm reference, but held (the look, not a repaint).
      const out = gradePixel(g, undefined, 0.4, 0.5, 0.6);
      expect(out[0] - out[2]).toBeGreaterThan(-0.2 + 0.05);
      const half = gradePixel({ ...g, match: { ...g.match!, strength: 0.5 } }, undefined, 0.4, 0.5, 0.6);
      expect(half[0]).toBeGreaterThan(0.4);
      expect(half[0]).toBeLessThan(out[0]);
      expect(skinness(0.85, 0.6, 0.45)).toBeGreaterThan(0.6);
      expect(skinness(0.2, 0.4, 0.9)).toBe(0);
      const skin = [0.85, 0.6, 0.45] as const;
      const free = gradePixel(g, undefined, ...skin);
      const held = gradePixel({ ...g, match: { ...g.match!, skin: true } }, undefined, ...skin);
      const moved = (c: number[]) => Math.hypot(c[0] - skin[0], c[1] - skin[1], c[2] - skin[2]);
      expect(moved(held)).toBeLessThan(moved(free) * 0.6);
    });

    it('Color Match moves the look, not the content: a green wall stays green, blacks and detail survive', () => {
      const make = (parts: [number[], number][]) => {
        const out: number[] = [];
        for (const [rgb, n] of parts) for (let i = 0; i < n; i++) out.push(...rgb.map((v, c) => Math.round(v * 255 + ((i % 9) - 4) * 3 * (c + 1))), 255);
        return new Uint8ClampedArray(out);
      };
      // A reel shot against a mint wall, matched to a warm close-up portrait (mostly skin and blonde hair).
      const wall = [0.62, 0.8, 0.72] as const, black = [0.12, 0.09, 0.08] as const;
      const from = statsOf(make([[[...wall], 600], [[0.93, 0.93, 0.92], 200], [[0.78, 0.56, 0.45], 80], [[...black], 80]]));
      const to = statsOf(make([[[0.88, 0.66, 0.52], 500], [[0.82, 0.68, 0.42], 250], [[0.86, 0.8, 0.7], 250]]));
      const g = G({ match: { ref: 'portrait.jpg', from, to, strength: 1, skin: true } });
      const w = gradePixel(g, undefined, ...wall);
      expect(w[1]).toBeGreaterThan(w[0]);
      expect(gradePixel(g, undefined, ...black)[0]).toBeLessThan(0.25);
      // The look still arrives: the picture warms up.
      const grey = gradePixel(g, undefined, 0.5, 0.5, 0.5);
      expect(grey[0] - grey[2]).toBeGreaterThan(0.04);
      // No flattening or clipping: a ramp of greys stays a ramp.
      let last = -1;
      for (let v = 0.02; v <= 0.98; v += 0.04) {
        const y = luma3(gradePixel(g, undefined, v, v, v));
        expect(y - last).toBeGreaterThan(0.004);
        last = y;
      }
      // A match saved before this change (mean and spread only) still works.
      const old = G({ match: { ref: 'old', from: { m: from.m, s: from.s }, to: { m: to.m, s: to.s }, strength: 1, skin: false } });
      expect(gradePixel(old, undefined, 0.5, 0.5, 0.5)[0]).toBeGreaterThan(0.5);
    });

    const luma3 = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    it('auto balance fixes a blue, dark frame', () => {
      const a = new Uint8ClampedArray(400).map((_, i) => [40, 50, 90, 255][i % 4]);
      const b = autoBalance(a);
      expect(b.exposure).toBeGreaterThan(0.3);
      expect(b.temperature).toBeGreaterThan(0.2);
      const fixed = gradePixel(G(b), undefined, 40 / 255, 50 / 255, 90 / 255);
      expect(fixed[2] / fixed[0]).toBeLessThan(0.9 * (90 / 40));
      expect(luma3(fixed)).toBeGreaterThan(luma3([40 / 255, 50 / 255, 90 / 255]));
    });

    it('bakes a sharp grade into a finer LUT', () => {
      const g = G({ qual: { ...qualifierFor(0.9, 0.5, 0.15), satAdj: 0.5, hueShift: 0, expAdj: 0 } });
      const l = bakeGrade(g);
      expect(l.size).toBe(49);
      const want = gradePixel(g, undefined, 0.9, 0.5, 0.15);
      near(sampleLut(l, 0.9, 0.5, 0.15), want, 0.03);
    });
  });
});

describe('parallel nodes and grade steps', () => {
  it('parallel nodes start from the same picture and are averaged', async () => {
    const { gradePixel, NEUTRAL, newNode } = await import('./color');
    const a = { ...newNode('A'), exposure: 1 };
    const b = { ...newNode('B'), saturation: -1 };
    const v = 0.4;
    const ra = gradePixel({ ...NEUTRAL, nodes: [a] }, undefined, v, 0.2, 0.1);
    const rb = gradePixel({ ...NEUTRAL, nodes: [b] }, undefined, v, 0.2, 0.1);
    const par = gradePixel({ ...NEUTRAL, nodes: [a, { ...b, parallel: true }] }, undefined, v, 0.2, 0.1);
    for (let i = 0; i < 3; i++) expect(par[i]).toBeCloseTo((ra[i] + rb[i]) / 2, 6);
    const serial = gradePixel({ ...NEUTRAL, nodes: [a, b] }, undefined, v, 0.2, 0.1);
    expect(Math.abs(serial[0] - par[0])).toBeGreaterThan(0.01);
  });
  it('cuts the grade at every power window', async () => {
    const { gradeStages, NEUTRAL, newNode } = await import('./color');
    const w = { shape: 'circle' as const, x: 0, y: 0, w: 0.3, h: 0.3, rotation: 0, feather: 0, round: 0, invert: false };
    const g = { ...NEUTRAL, exposure: 0.2, nodes: [{ ...newNode('A'), contrast: 0.2 }, { ...newNode('W1'), exposure: 1, window: w }, { ...newNode('P'), saturation: 0.3, parallel: true }, { ...newNode('B'), tint: 0.2 }, { ...newNode('W2'), exposure: -1, window: { ...w, x: 0.3 } }] };
    const st = gradeStages(g);
    expect(st.map((s) => [s.grade.nodes!.map((n) => n.name).join('+'), !!s.window])).toEqual([['A', false], ['W1+P', true], ['B', false], ['W2', true]]);
    expect(st[0].grade.exposure).toBe(0.2);
    expect(st[1].grade.exposure).toBe(0);
    // No windows: one step, the whole grade.
    expect(gradeStages({ ...g, nodes: [g.nodes[0]] })).toHaveLength(1);
  });
  it('a window follows the tracked point', async () => {
    const { windowOffset } = await import('./color');
    const w = { shape: 'circle' as const, x: 0, y: 0, w: 0.3, h: 0.3, rotation: 0, feather: 0, round: 0, invert: false, follow: true };
    const tr = { box: { x: 0, y: 0, w: 0.1, h: 0.1 }, at: 0, path: [{ t: 0, x: 0.5, y: 0.5 }, { t: 2, x: 0.7, y: 0.4 }] };
    const o = windowOffset(w, tr, 1);
    expect(o.x).toBeCloseTo(0.1, 6);
    expect(o.y).toBeCloseTo(-0.05, 6);
    expect(windowOffset({ ...w, follow: false }, tr, 1)).toEqual({ x: 0, y: 0 });
  });
});
