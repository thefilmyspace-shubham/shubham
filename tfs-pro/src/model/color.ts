// Colour grading. Every adjustment and the user's LUT are baked into ONE 3D LUT, which the
// preview (WebGL) and the export (FFmpeg lut3d) both use, so they always look the same.
import { ColorGrade, ColorMatch, ColorNode, ColorStats, Correction, CurvePts, Curves, Mask, Qualifier, Tracking, Wheel, Wheels } from './types';
import { pointAt } from './tracking';

export type Sliders = Pick<Correction, 'exposure' | 'temperature' | 'tint' | 'contrast' | 'highlights' | 'shadows' | 'saturation' | 'vibrance'>;
export const NEUTRAL: Sliders = { exposure: 0, temperature: 0, tint: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, vibrance: 0 };

export const SLIDER_KEYS = Object.keys(NEUTRAL) as (keyof Sliders)[];

export const ZERO_WHEEL: Wheel = { x: 0, y: 0, m: 0 };
export const NEUTRAL_WHEELS: Wheels = { lift: ZERO_WHEEL, gamma: ZERO_WHEEL, gain: ZERO_WHEEL, offset: ZERO_WHEEL };

const wheelOn = (w?: Wheel) => !!w && (Math.abs(w.x) > 1e-4 || Math.abs(w.y) > 1e-4 || Math.abs(w.m) > 1e-4);
/** A curve that changes something (not missing and not the straight / flat line). */
export function curveOn(pts: CurvePts | undefined, flat: boolean): boolean {
  if (!pts || !pts.length) return false;
  return pts.some(([x, y]) => Math.abs(y - (flat ? 0.5 : x)) > 1e-3);
}
const qualOn = (q?: Qualifier) => !!q && (Math.abs(q.hueShift) > 1e-4 || Math.abs(q.satAdj) > 1e-4 || Math.abs(q.expAdj) > 1e-4);

/** Does this set of corrections change anything? */
export function correctionOn(c: Partial<Correction> | undefined): boolean {
  if (!c) return false;
  if (SLIDER_KEYS.some((k) => Math.abs((c[k] as number) ?? 0) > 1e-4)) return true;
  if (c.wheels && Object.values(c.wheels).some(wheelOn)) return true;
  const cv = c.curves;
  if (cv && (curveOn(cv.y, false) || curveOn(cv.r, false) || curveOn(cv.g, false) || curveOn(cv.b, false) || curveOn(cv.hueSat, true) || curveOn(cv.hueHue, true) || curveOn(cv.lumSat, true))) return true;
  return qualOn(c.qual);
}

/** Keep a grade on the clip (even a neutral one) while it has nodes or tools the user set up. */
export const keepGrade = (g?: ColorGrade) => !!g && (isGraded(g) || !!(g.nodes?.length || g.qual || g.wheels || g.curves || g.match));

export const isGraded = (g?: ColorGrade) =>
  !!g && (!!g.lut || (!!g.match && g.match.strength > 0) || correctionOn(g) || (g.nodes ?? []).some((n) => !n.off && correctionOn(n)));

/** A 3D LUT: size³ RGB entries, red fastest (the .cube order). */
export interface Lut {
  size: number;
  data: Float32Array;
  /** Input range of the .cube (almost always 0..1). */
  min?: [number, number, number];
  max?: [number, number, number];
}

/** Read a .cube file (Resolve / DJI / Adobe). Throws with a readable message when it is not one. */
export function parseCube(text: string): Lut {
  let size = 0;
  let min: [number, number, number] = [0, 0, 0];
  let max: [number, number, number] = [1, 1, 1];
  const nums: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'LUT_3D_SIZE') size = Number(parts[1]);
    else if (key === 'LUT_1D_SIZE') throw new Error('Ye 1D LUT hai; sirf 3D .cube LUT chalta hai');
    else if (key === 'DOMAIN_MIN') min = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    else if (key === 'DOMAIN_MAX') max = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    else if (/^[-+.\d]/.test(parts[0]) && parts.length >= 3) nums.push(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  }
  if (!size || size < 2 || size > 256) throw new Error('LUT_3D_SIZE nahi mila: ye .cube LUT nahi lagta');
  if (nums.length !== size ** 3 * 3 || nums.some((n) => !Number.isFinite(n))) throw new Error(`LUT adhoora hai (${nums.length / 3} mein se ${size ** 3} rang)`);
  return { size, data: Float32Array.from(nums), min, max };
}

/** Trilinear lookup of an RGB colour (0..1) in a LUT. */
export function sampleLut(l: Lut, r: number, g: number, b: number): [number, number, number] {
  const n = l.size - 1;
  const mn = l.min ?? [0, 0, 0];
  const mx = l.max ?? [1, 1, 1];
  const at = (v: number, i: number) => Math.min(n, Math.max(0, ((v - mn[i]) / (mx[i] - mn[i])) * n));
  const x = at(r, 0), y = at(g, 1), z = at(b, 2);
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const x1 = Math.min(n, x0 + 1), y1 = Math.min(n, y0 + 1), z1 = Math.min(n, z0 + 1);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const S = l.size;
  const out: [number, number, number] = [0, 0, 0];
  const d = l.data;
  for (let c = 0; c < 3; c++) {
    const v = (i: number, j: number, k: number) => d[(i + j * S + k * S * S) * 3 + c];
    const c00 = v(x0, y0, z0) * (1 - fx) + v(x1, y0, z0) * fx;
    const c10 = v(x0, y1, z0) * (1 - fx) + v(x1, y1, z0) * fx;
    const c01 = v(x0, y0, z1) * (1 - fx) + v(x1, y0, z1) * fx;
    const c11 = v(x0, y1, z1) * (1 - fx) + v(x1, y1, z1) * fx;
    out[c] = (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
  }
  return out;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lin = (v: number) => Math.pow(Math.max(0, v), 2.2);
const gam = (v: number) => Math.pow(clamp(v), 1 / 2.2);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const smooth = (e0: number, e1: number, x: number) => {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
type RGB = [number, number, number];

// ---- Rec.709 luma / chroma. The wheels, the vectorscope, the hue curves and the qualifier all use
// the same chroma plane, so a push towards a colour on a wheel lands on that colour on the scope.
const KB = 0.0722, KR = 0.2126;
export function toYcc(r: number, g: number, b: number): RGB {
  const y = luma(r, g, b);
  return [y, (b - y) / (2 * (1 - KB)), (r - y) / (2 * (1 - KR))];
}
export function fromYcc(y: number, cb: number, cr: number): RGB {
  const r = y + 2 * (1 - KR) * cr;
  const b = y + 2 * (1 - KB) * cb;
  const g = (y - KR * r - KB * b) / (1 - KR - KB);
  return [r, g, b];
}
/** Angle of pure red on the chroma plane: hue 0. Hue grows red → yellow → green → cyan → blue → magenta. */
const RED_ANGLE = Math.atan2(toYcc(1, 0, 0)[2], toYcc(1, 0, 0)[1]);
const TAU = Math.PI * 2;
/** Hue (0..1, red 0) of a chroma vector. */
export const hueOf = (cb: number, cr: number) => ((((Math.atan2(cr, cb) - RED_ANGLE) / TAU) % 1) + 1) % 1;
/** Chroma direction for a hue (0..1). */
export const hueDir = (h: number): [number, number] => [Math.cos(RED_ANGLE + h * TAU), Math.sin(RED_ANGLE + h * TAU)];
/** A display colour for a hue (for hue bars and wheels). */
export function hueColor(h: number, chroma = 0.3, y = 0.5): RGB {
  const [cb, cr] = hueDir(h);
  return fromYcc(y, cb * chroma, cr * chroma).map(clamp) as RGB;
}
/** Saturation 0..1 of a colour on our chroma plane (0.5 of chroma = fully saturated). */
const satOf = (cb: number, cr: number) => Math.min(1, Math.hypot(cb, cr) / 0.5);

// ---- Curves: smooth monotone splines (Fritsch-Carlson), baked into tables.
const TABLE = 1024;
type CurveKind = 'line' | 'flat' | 'periodic';
function splineTable(pts: CurvePts, kind: CurveKind, size = TABLE): Float32Array {
  let p = [...pts].sort((a, b) => a[0] - b[0]);
  if (kind === 'periodic') p = [...p.map(([x, y]) => [x - 1, y] as [number, number]), ...p, ...p.map(([x, y]) => [x + 1, y] as [number, number])];
  else {
    // A curve without its ends: the straight line runs to the corners, a flat one stays level.
    if (!p.length || p[0][0] > 0) p.unshift([0, kind === 'flat' ? (p[0]?.[1] ?? 0.5) : 0]);
    if (p[p.length - 1][0] < 1) p.push([1, kind === 'flat' ? p[p.length - 1][1] : 1]);
  }
  // Points with the same x: keep the last.
  p = p.filter((q, i) => i === p.length - 1 || p[i + 1][0] - q[0] > 1e-6);
  const n = p.length;
  const out = new Float32Array(size);
  if (n === 1) return out.fill(p[0][1]);
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m: number[] = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let k = 0;
  for (let j = 0; j < size; j++) {
    const x = j / (size - 1);
    while (k < n - 2 && x > p[k + 1][0]) k++;
    const x0 = p[k][0], x1 = p[k + 1][0];
    const hh = x1 - x0;
    const t = Math.min(1, Math.max(0, (x - x0) / hh));
    const t2 = t * t, t3 = t2 * t;
    out[j] = (2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * hh * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * hh * m[k + 1];
  }
  return out;
}
const look = (t: Float32Array, x: number) => {
  const f = clamp(x) * (t.length - 1);
  const i = Math.floor(f);
  return i >= t.length - 1 ? t[t.length - 1] : t[i] + (t[i + 1] - t[i]) * (f - i);
};
/** One curve as a function (for drawing it): the same maths the grade uses. */
export function curveFn(pts: CurvePts, kind: CurveKind): (x: number) => number {
  const t = splineTable(pts, kind);
  return (x) => look(t, kind === 'periodic' ? ((x % 1) + 1) % 1 : x);
}

// ---- Lab, for Color Match.
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055);
const fLab = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t * t * t > 216 / 24389 ? t * t * t : (116 * t - 16) / (24389 / 27));
export function rgbToLab(r: number, g: number, b: number): RGB {
  const R = toLin(clamp(r)), G = toLin(clamp(g)), B = toLin(clamp(b));
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const fx = fLab(X), fy = fLab(Y), fz = fLab(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function labToRgb(L: number, a: number, bb: number): RGB {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - bb / 200;
  const X = fInv(fx) * 0.95047, Y = fInv(fy), Z = fInv(fz) * 1.08883;
  const R = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  const G = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  const B = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  return [toSrgb(R), toSrgb(G), toSrgb(B)];
}

/** Soft membership of a lightness (L 0..100) in shadows, mids and highlights. */
function bands(L: number): RGB {
  const sh = 1 - smooth(20, 45, L);
  const hi = smooth(55, 80, L);
  return [sh, Math.max(0, 1 - sh - hi), hi];
}

/**
 * What Color Match reads from a picture (RGBA 0..255, every `step`-th pixel, see-through ones skipped):
 * the Lab mean and spread, the tone (L percentiles), and the look's colour cast per tone band.
 * The cast is read from near-neutral pixels and never from skin, so a close-up face or a green wall
 * (what is in the picture) is not mistaken for the grade (how it was coloured).
 */
export function statsOf(px: ArrayLike<number>, map?: (r: number, g: number, b: number) => RGB, step = 1): ColorStats {
  const sum = [0, 0, 0], sq = [0, 0, 0];
  const hist = new Float64Array(201);
  // Shadows, mids, highlights, and all of them together (used where a band has too few pixels).
  const cast = [0, 1, 2, 3].map(() => [0, 0, 0]);
  // The same with skin counted, for a picture that is nearly all skin (or skin-coloured).
  const castAll = [0, 1, 2, 3].map(() => [0, 0, 0]);
  let n = 0, cSum = 0, cW = 0, cAll = 0;
  for (let i = 0; i < px.length; i += 4 * step) {
    if (px[i + 3] < 128) continue;
    let r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    if (map) [r, g, b] = map(r, g, b);
    const lab = rgbToLab(r, g, b);
    for (let c = 0; c < 3; c++) {
      sum[c] += lab[c];
      sq[c] += lab[c] * lab[c];
    }
    hist[Math.max(0, Math.min(200, Math.round(lab[0] * 2)))]++;
    const notSkin = 1 - skinness(clamp(r), clamp(g), clamp(b));
    const C = Math.hypot(lab[1], lab[2]);
    cSum += C * notSkin;
    cW += notSkin;
    cAll += C;
    const neutral = 1 / (1 + (C / 8) ** 2);
    [...bands(lab[0]), 1].forEach((k, j) => {
      for (const [acc, w] of [[cast, neutral * notSkin], [castAll, neutral]] as const) {
        acc[j][0] += lab[1] * w * k;
        acc[j][1] += lab[2] * w * k;
        acc[j][2] += w * k;
      }
    });
    n++;
  }
  const total = Math.max(1, n);
  const m = sum.map((v) => v / total) as RGB;
  const s = sq.map((v, c) => Math.sqrt(Math.max(0, v / total - m[c] * m[c]))) as RGB;
  const pct = (p: number) => {
    let acc = 0;
    for (let i = 0; i <= 200; i++) if ((acc += hist[i]) >= p * total) return i / 2;
    return 100;
  };
  const mostlySkin = cast[3][2] < 0.01 * total;
  return {
    m, s,
    q: [pct(0.05), pct(0.5), pct(0.95)],
    cast: (mostlySkin ? castAll : cast).map(([a, b, w]) => (w > 1e-6 ? [a / w, b / w, w / total] : [0, 0, 0])),
    c: mostlySkin || cW < 0.05 * total ? cAll / total : cSum / cW,
  };
}

/** Skin likeness of a colour (0..1): warm orange hues at moderate saturation. */
export function skinness(r: number, g: number, b: number): number {
  const [y, cb, cr] = toYcc(r, g, b);
  const h = hueOf(cb, cr);
  const d = Math.min(Math.abs(h - 0.1), 1 - Math.abs(h - 0.1));
  const s = satOf(cb, cr);
  return (1 - smooth(0.04, 0.1, d)) * smooth(0.08, 0.18, s) * (1 - smooth(0.6, 0.85, s)) * smooth(0.12, 0.25, y);
}

const limit = (v: number, a: number) => Math.max(-a, Math.min(a, v));

/** The tone part of Color Match: L through (0,0), the three percentiles moved a little towards the reference, (100,100). */
export function toneMap(from: [number, number, number], to: [number, number, number]): (L: number) => number {
  const moves = [8, 10, 8];
  const xs = [0, ...from, 100];
  const ys = [0, ...from.map((f, i) => f + limit(to[i] - f, moves[i])), 100];
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < 2) return (L) => L;
  // Never flat (that loses detail) and never steep (that clips it).
  for (let i = 1; i < xs.length; i++) {
    const dx = xs[i] - xs[i - 1];
    ys[i] = Math.max(ys[i - 1] + 0.6 * dx, Math.min(ys[i - 1] + 1.6 * dx, ys[i]));
  }
  ys[ys.length - 1] = 100;
  return (L) => {
    if (L <= 0 || L >= 100) return L;
    let i = 1;
    while (xs[i] < L) i++;
    const t = (L - xs[i - 1]) / (xs[i] - xs[i - 1]);
    return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
  };
}

const tones = new WeakMap<ColorMatch, (L: number) => number>();
const inGamut = (c: RGB) => c.every((v) => v >= -0.002 && v <= 1.002);

/**
 * Color Match. With full stats it moves the look, not the content: the tone a little (percentiles, never
 * clipped or flattened), the colour cast per tone band (limited, so a green wall stays green), and the
 * overall saturation. Colours that would leave the screen's range lose chroma instead of clipping, so detail stays.
 * Older matches (mean and spread only) keep the Reinhard transfer they were made with.
 */
function matchPixel(mt: ColorMatch, r: number, g: number, b: number): RGB {
  const lab = rgbToLab(r, g, b);
  let R: number, G: number, B: number;
  const { from, to } = mt;
  if (from.q && to.q && from.cast && to.cast) {
    let tone = tones.get(mt);
    if (!tone) tones.set(mt, (tone = toneMap(from.q, to.q)));
    const L = tone(lab[0]);
    const k = bands(lab[0]);
    let da = 0, db = 0;
    const all = (c: [number, number, number][]) => c[3] ?? [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      let f = from.cast[j], t = to.cast[j];
      if (f[2] < 0.01 || t[2] < 0.01) [f, t] = [all(from.cast), all(to.cast)];
      if (f[2] < 0.01 || t[2] < 0.01) continue;
      // Warm / cool moves are what looks are made of; a green / magenta move is held smaller (it reads as a fault).
      const a = limit(t[0] - f[0], 4), bb = t[1] - f[1];
      const len = Math.hypot(a, bb), s = len > 8 ? 8 / len : 1;
      da += a * s * k[j];
      db += bb * s * k[j];
    }
    const sat = from.c && to.c && from.c > 2 ? Math.max(0.8, Math.min(1.25, to.c / from.c)) : 1;
    const A = (lab[1] + da) * sat, Bb = (lab[2] + db) * sat;
    let out = labToRgb(L, A, Bb);
    if (!inGamut(out)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(labToRgb(L, A * mid, Bb * mid))) lo = mid;
        else hi = mid;
      }
      out = labToRgb(L, A * lo, Bb * lo);
    }
    [R, G, B] = out;
  } else {
    const out = lab.map((v, c) => {
      const k = Math.min(2.5, Math.max(0.4, to.s[c] / Math.max(1e-3, from.s[c])));
      return (v - from.m[c]) * k + to.m[c];
    }) as RGB;
    [R, G, B] = labToRgb(...out);
  }
  const a = mt.strength * (mt.skin ? 1 - 0.75 * skinness(r, g, b) : 1);
  return [r + (clamp(R) - r) * a, g + (clamp(G) - g) * a, b + (clamp(B) - b) * a];
}

/** Starting exposure and white balance that bring a frame towards neutral grey (60%, so looks survive). */
export function autoBalance(px: ArrayLike<number>, step = 1): { exposure: number; temperature: number; tint: number } {
  let R = 0, G = 0, B = 0, n = 0;
  for (let i = 0; i < px.length; i += 4 * step) {
    if (px[i + 3] < 128) continue;
    R += lin(px[i] / 255);
    G += lin(px[i + 1] / 255);
    B += lin(px[i + 2] / 255);
    n++;
  }
  if (!n) return { exposure: 0, temperature: 0, tint: 0 };
  R /= n; G /= n; B /= n;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const cl = (v: number, a: number) => Math.round(Math.max(-a, Math.min(a, v)) * 100) / 100;
  const exposure = Y > 1e-4 ? cl(0.6 * Math.log2(0.18 / Y), 1.5) : 0;
  const temperature = R + B > 1e-4 ? cl(0.6 * ((B - R) / (0.18 * (R + B))), 1) : 0;
  const tint = G > 1e-4 ? cl(0.6 * ((1 - (R + B) / 2 / G) / 0.12), 1) : 0;
  return { exposure, temperature, tint };
}

// ---- One node's corrections, prepared once per bake (curves as tables).
interface Prepared {
  c: Correction;
  wheel?: { lift: RGB; gain: RGB; exp: RGB; off: RGB };
  y?: Float32Array; r?: Float32Array; g?: Float32Array; b?: Float32Array;
  hueSat?: Float32Array; hueHue?: Float32Array; lumSat?: Float32Array;
}
/** RGB push of a wheel's colour part (no change in brightness). */
function push(w: Wheel, k: number): RGB {
  return fromYcc(0, w.x * k, w.y * k);
}
function prepare(c: Correction): Prepared {
  const p: Prepared = { c };
  const w = c.wheels;
  if (w && Object.values(w).some(wheelOn)) {
    const L = push(w.lift, 0.1), G = push(w.gain, 0.2), Gm = push(w.gamma, 0.3), O = push(w.offset, 0.1);
    p.wheel = {
      lift: L.map((v) => 0.25 * w.lift.m + v) as RGB,
      gain: G.map((v) => 1 + 0.5 * w.gain.m + v) as RGB,
      exp: Gm.map((v) => Math.pow(2, -(w.gamma.m + v))) as RGB,
      off: O.map((v) => 0.2 * w.offset.m + v) as RGB,
    };
  }
  const cv: Curves = c.curves ?? {};
  for (const k of ['y', 'r', 'g', 'b'] as const) if (curveOn(cv[k], false)) p[k] = splineTable(cv[k]!, 'line');
  if (curveOn(cv.hueSat, true)) p.hueSat = splineTable(cv.hueSat!, 'periodic');
  if (curveOn(cv.hueHue, true)) p.hueHue = splineTable(cv.hueHue!, 'periodic');
  if (curveOn(cv.lumSat, true)) p.lumSat = splineTable(cv.lumSat!, 'flat');
  return p;
}

/** How much a colour is inside a qualifier (0..1). */
export function qualMatte(q: Qualifier, r: number, g: number, b: number): number {
  const [y, cb, cr] = toYcc(r, g, b);
  const s = satOf(cb, cr);
  const h = hueOf(cb, cr);
  const d = Math.min(Math.abs(h - q.hue), 1 - Math.abs(h - q.hue));
  const soft = Math.max(0.005, q.soft);
  const mh = q.width >= 0.5 ? 1 : 1 - smooth(q.width, q.width + soft, d);
  const ms = smooth(q.sat[0] - soft, q.sat[0], s) * (1 - smooth(q.sat[1], q.sat[1] + soft, s));
  const ml = smooth(q.lum[0] - soft, q.lum[0], y) * (1 - smooth(q.lum[1], q.lum[1] + soft, y));
  const m = mh * ms * ml;
  return q.invert ? 1 - m : m;
}

/** A qualifier around one picked colour. */
export function qualifierFor(r: number, g: number, b: number, old?: Qualifier): Qualifier {
  const [y, cb, cr] = toYcc(r, g, b);
  const s = satOf(cb, cr);
  return {
    hue: Math.round(hueOf(cb, cr) * 1000) / 1000,
    width: 0.06,
    sat: [Math.max(0, Math.round((s - 0.25) * 100) / 100), 1],
    lum: [Math.max(0, Math.round((y - 0.35) * 100) / 100), Math.min(1, Math.round((y + 0.35) * 100) / 100)],
    soft: 0.06,
    invert: false,
    hueShift: old?.hueShift ?? 0,
    satAdj: old?.satAdj ?? 0,
    expAdj: old?.expAdj ?? 0,
  };
}

/** Exposure and white balance in linear light (before the LUT, like on a camera). */
function primaryIn(c: Correction, r: number, gg: number, b: number): RGB {
  if (!c.exposure && !c.temperature && !c.tint) return [r, gg, b];
  const k = Math.pow(2, c.exposure);
  const wr = 1 + 0.18 * c.temperature;
  const wb = 1 - 0.18 * c.temperature;
  const wg = 1 - 0.12 * c.tint;
  return [gam(lin(r) * k * wr), gam(lin(gg) * k * wg), gam(lin(b) * k * wb)];
}

/** Everything after exposure / WB in one node: contrast, highlights / shadows, wheels, curves, qualifier, saturation. */
function primaryOut(p: Prepared, rgb: RGB, highlight = false): RGB {
  const c = p.c;
  let [R, G, B] = rgb;
  // Contrast around middle grey.
  const k = 1 + c.contrast;
  R = (R - 0.5) * k + 0.5;
  G = (G - 0.5) * k + 0.5;
  B = (B - 0.5) * k + 0.5;
  // Highlights and shadows: lift or pull the bright and the dark parts only.
  const L = clamp(luma(R, G, B));
  const lift = 0.3 * c.shadows * (1 - L) * (1 - L) + 0.3 * c.highlights * L * L;
  R += lift;
  G += lift;
  B += lift;
  // Lift / Gamma / Gain / Offset (per channel).
  if (p.wheel) {
    const w = p.wheel;
    const one = (v: number, i: number) => {
      let y = w.lift[i] + v * (w.gain[i] - w.lift[i]);
      y = y > 0 ? Math.pow(y, w.exp[i]) : y;
      return y + w.off[i];
    };
    R = one(R, 0);
    G = one(G, 1);
    B = one(B, 2);
  }
  // Curves: master first, then each channel.
  if (p.y) {
    R = look(p.y, R);
    G = look(p.y, G);
    B = look(p.y, B);
  }
  if (p.r) R = look(p.r, R);
  if (p.g) G = look(p.g, G);
  if (p.b) B = look(p.b, B);
  // Hue curves on the chroma plane (brightness stays).
  if (p.hueSat || p.hueHue || p.lumSat) {
    const [y, c0, c1] = toYcc(R, G, B);
    let cb = c0, cr = c1;
    const h = hueOf(cb, cr);
    const w = smooth(0.005, 0.04, Math.hypot(cb, cr));
    let s = 1;
    if (p.hueSat) s *= 1 + (look(p.hueSat, h) * 2 - 1) * w;
    if (p.lumSat) s *= look(p.lumSat, y) * 2;
    if (p.hueHue) {
      const a = (look(p.hueHue, h) - 0.5) * 0.5 * TAU * w;
      const ca = Math.cos(a), sa = Math.sin(a);
      [cb, cr] = [cb * ca - cr * sa, cb * sa + cr * ca];
    }
    [R, G, B] = fromYcc(y, cb * s, cr * s);
  }
  // HSL qualifier: change only the picked colours.
  if (c.qual) {
    const m = qualMatte(c.qual, clamp(R), clamp(G), clamp(B));
    if (highlight) {
      const g = 0.25 + 0.5 * clamp(luma(R, G, B));
      return [g + (clamp(R) - g) * m, g + (clamp(G) - g) * m, g + (clamp(B) - g) * m];
    }
    if (m > 1e-4 && qualOn(c.qual)) {
      const q = c.qual;
      const [y, cb, cr] = toYcc(R, G, B);
      const a = q.hueShift * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const s = Math.max(0, 1 + q.satAdj);
      const e = Math.pow(2, q.expAdj);
      const [r2, g2, b2] = fromYcc(y * e, (cb * ca - cr * sa) * s * e, (cb * sa + cr * ca) * s * e);
      R += (r2 - R) * m;
      G += (g2 - G) * m;
      B += (b2 - B) * m;
    }
  }
  // Saturation, then vibrance (more for dull colours, skin stays natural).
  const L2 = luma(R, G, B);
  const sat = Math.max(R, G, B) - Math.min(R, G, B);
  const s = (1 + c.saturation) * (1 + c.vibrance * (1 - clamp(sat * 1.5)));
  return [clamp(L2 + (R - L2) * s), clamp(L2 + (G - L2) * s), clamp(L2 + (B - L2) * s)];
}

export interface GradeFn {
  (r: number, g: number, b: number): RGB;
}

/**
 * The grade as a function of one colour, prepared once (curve tables). `until` stops before a
 * node's qualifier and gives the colour that qualifier sees (for the picker); `highlight` shows that
 * node's qualifier selection in colour and the rest grey.
 */
export function compileGrade(g: ColorGrade, user?: Lut, opts: { highlight?: number; until?: number } = {}): GradeFn {
  const base = { ...NEUTRAL, ...g };
  const p0 = prepare(base);
  const nodes = (g.nodes ?? []).filter((n) => !n.off).map((n) => ({ n, p: prepare({ ...NEUTRAL, ...n }) }));
  const allNodes = g.nodes ?? [];
  // `until` and `highlight` count nodes the way the node list shows them (1 = first).
  const idx = (i: number) => allNodes.indexOf(nodes[i].n) + 2;
  const stopAt = (p: Prepared, rgb: RGB): RGB => primaryOut({ ...p, c: { ...p.c, qual: undefined, saturation: 0, vibrance: 0 } }, rgb);
  return (r, gg, b) => {
    let px = primaryIn(base, r, gg, b);
    if (user && g.lut) {
      const l = sampleLut(user, px[0], px[1], px[2]);
      const a = g.lut.amount;
      px = [px[0] + (l[0] - px[0]) * a, px[1] + (l[1] - px[1]) * a, px[2] + (l[2] - px[2]) * a];
    }
    if (g.match && g.match.strength > 0) px = matchPixel(g.match, clamp(px[0]), clamp(px[1]), clamp(px[2]));
    if (opts.until === 1) return stopAt(p0, px);
    px = primaryOut(p0, px, opts.highlight === 1);
    for (let i = 0; i < nodes.length; ) {
      // A node and the parallel nodes under it all start from the same picture; their results are averaged.
      let j = i + 1;
      while (j < nodes.length && nodes[j].n.parallel) j++;
      const input = px;
      let acc: RGB = [0, 0, 0];
      for (let k = i; k < j; k++) {
        const { n, p } = nodes[k];
        let q = primaryIn(n, input[0], input[1], input[2]);
        if (opts.until === idx(k)) return stopAt(p, q);
        q = primaryOut(p, q, opts.highlight === idx(k));
        acc = [acc[0] + q[0], acc[1] + q[1], acc[2] + q[2]];
      }
      const m = j - i;
      px = [acc[0] / m, acc[1] / m, acc[2] / m];
      i = j;
    }
    return px;
  };
}

/** One colour through the whole grade (what every LUT entry is made of). */
export function gradePixel(g: ColorGrade, user: Lut | undefined, r: number, gg: number, b: number): [number, number, number] {
  return compileGrade(g, user)(r, gg, b);
}

export const GRADE_SIZE = 33;
/** Qualifiers and hue curves have sharp edges: a finer LUT keeps them clean. */
export function gradeSize(g: ColorGrade): number {
  const sharp = (c: Partial<Correction>) => qualOn(c.qual) || curveOn(c.curves?.hueHue, true) || curveOn(c.curves?.hueSat, true);
  return sharp(g) || (g.nodes ?? []).some((n) => !n.off && sharp(n)) ? 49 : GRADE_SIZE;
}

const bakeCache = new Map<string, Lut>();

/** The whole grade as one LUT. Cached by settings, so dragging a slider back is instant. */
export function bakeGrade(g: ColorGrade, user?: Lut, size = gradeSize(g), opts: { highlight?: number } = {}): Lut {
  const key = JSON.stringify([g, size, opts.highlight ?? 0, user ? user.size + ':' + user.data.length + ':' + user.data[user.data.length >> 1] : 0]);
  const hit = bakeCache.get(key);
  if (hit) return hit;
  const f = compileGrade(g, user, opts);
  const data = new Float32Array(size ** 3 * 3);
  const n = size - 1;
  let o = 0;
  for (let bi = 0; bi < size; bi++)
    for (let gi = 0; gi < size; gi++)
      for (let ri = 0; ri < size; ri++) {
        const [r, gg, b] = f(ri / n, gi / n, bi / n);
        data[o++] = r;
        data[o++] = gg;
        data[o++] = b;
      }
  const lut = { size, data };
  if (bakeCache.size > 40) bakeCache.clear();
  bakeCache.set(key, lut);
  return lut;
}

/** The first switched-on node with a power window. */
export function windowNode(g?: ColorGrade): ColorNode | undefined {
  return g?.nodes?.find((n) => !n.off && n.window);
}

/** One step of a grade: a LUT, shown everywhere or only inside a power window. */
export interface GradeStage {
  grade: ColorGrade;
  window?: Mask;
}

/**
 * The grade cut where power windows are: node 1 and the nodes up to the first window in one stage,
 * each windowed node (with its parallel nodes) a stage of its own, the nodes after it the next…
 * Without windows this is one stage, the whole grade.
 */
export function gradeStages(g: ColorGrade): GradeStage[] {
  const on = (g.nodes ?? []).filter((n) => !n.off);
  const groups: ColorNode[][] = [];
  for (const n of on) {
    if (n.parallel && groups.length) groups[groups.length - 1].push(n);
    else groups.push([n]);
  }
  const out: GradeStage[] = [];
  let base: ColorGrade = { ...g, nodes: [] };
  for (const grp of groups) {
    const win = grp.find((n) => n.window)?.window;
    if (!win) {
      base.nodes!.push(...grp);
      continue;
    }
    if (isGraded(base)) out.push({ grade: base });
    // The window stage starts from a neutral node 1, so only this group's corrections are in it.
    out.push({ grade: { ...NEUTRAL, nodes: grp.map((n, i) => ({ ...n, parallel: i > 0 })) }, window: win });
    base = { ...NEUTRAL, nodes: [] };
  }
  if (isGraded(base)) out.push({ grade: base });
  return out;
}

/** Offset of a power window that follows the clip's tracking, at source time t (fractions of the frame). */
export function windowOffset(win: Mask, tracking: Tracking | undefined, t: number): { x: number; y: number } {
  if (!win.follow || !tracking?.path.length) return { x: 0, y: 0 };
  const a = pointAt(tracking.path, tracking.at);
  const b = pointAt(tracking.path, t);
  return { x: b.x - a.x, y: b.y - a.y };
}

/** A new node for the list. */
export function newNode(name: string): ColorNode {
  return { ...NEUTRAL, id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name };
}

/** A LUT as .cube text for FFmpeg's lut3d. */
export function cubeText(l: Lut): string {
  const lines = [`LUT_3D_SIZE ${l.size}`];
  for (let i = 0; i < l.data.length; i += 3) lines.push(`${l.data[i].toFixed(5)} ${l.data[i + 1].toFixed(5)} ${l.data[i + 2].toFixed(5)}`);
  return lines.join('\n') + '\n';
}

/** Starting points (TFS's own looks), all built from the same sliders. */
export const LOOKS: { id: string; name: string; g: Partial<ColorGrade> }[] = [
  { id: 'none', name: 'Original', g: {} },
  { id: 'punch', name: 'Punchy', g: { contrast: 0.15, saturation: 0.12, vibrance: 0.25 } },
  { id: 'warm', name: 'Warm reel', g: { temperature: 0.3, contrast: 0.08, vibrance: 0.15, shadows: 0.05 } },
  { id: 'cool', name: 'Cool clean', g: { temperature: -0.25, tint: 0.05, contrast: 0.05, highlights: 0.05 } },
  { id: 'film', name: 'Soft film', g: { contrast: -0.12, shadows: 0.15, highlights: -0.15, saturation: -0.12, temperature: 0.08 } },
  { id: 'moody', name: 'Moody', g: { exposure: -0.25, contrast: 0.2, saturation: -0.25, highlights: -0.2, temperature: -0.1 } },
  { id: 'food', name: 'Food pop', g: { temperature: 0.18, saturation: 0.15, vibrance: 0.3, contrast: 0.1 } },
  { id: 'bw', name: 'Black & white', g: { saturation: -1, contrast: 0.2 } },
];
