// Colour grading. Every adjustment and the user's LUT are baked into ONE 3D LUT, which the
// preview (WebGL) and the export (FFmpeg lut3d) both use, so they always look the same.
import { ColorGrade } from './types';

export const NEUTRAL: ColorGrade = { exposure: 0, temperature: 0, tint: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, vibrance: 0 };

export const isGraded = (g?: ColorGrade) =>
  !!g && (!!g.lut || (Object.keys(NEUTRAL) as (keyof typeof NEUTRAL)[]).some((k) => Math.abs((g[k] as number) ?? 0) > 1e-4));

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
const lin = (v: number) => Math.pow(v, 2.2);
const gam = (v: number) => Math.pow(clamp(v), 1 / 2.2);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** One colour through the whole grade (what every LUT entry is made of). */
export function gradePixel(g: ColorGrade, user: Lut | undefined, r: number, gg: number, b: number): [number, number, number] {
  // 1. Exposure and white balance, in linear light (before the LUT, like on a camera).
  const k = Math.pow(2, g.exposure);
  const wr = 1 + 0.18 * g.temperature;
  const wb = 1 - 0.18 * g.temperature;
  const wg = 1 - 0.12 * g.tint;
  let R = gam(lin(r) * k * wr);
  let G = gam(lin(gg) * k * wg);
  let B = gam(lin(b) * k * wb);
  // 2. The LUT (e.g. log to Rec.709), mixed by its amount.
  if (user && g.lut) {
    const [lr, lg, lb] = sampleLut(user, R, G, B);
    const a = g.lut.amount;
    R = R + (lr - R) * a;
    G = G + (lg - G) * a;
    B = B + (lb - B) * a;
  }
  // 3. Contrast around middle grey.
  const c = 1 + g.contrast;
  R = (R - 0.5) * c + 0.5;
  G = (G - 0.5) * c + 0.5;
  B = (B - 0.5) * c + 0.5;
  // 4. Highlights and shadows: lift or pull the bright and the dark parts only.
  const L = clamp(luma(R, G, B));
  const lift = 0.3 * g.shadows * (1 - L) * (1 - L) + 0.3 * g.highlights * L * L;
  R += lift;
  G += lift;
  B += lift;
  // 5. Saturation, then vibrance (more for dull colours, skin stays natural).
  const L2 = luma(R, G, B);
  const sat = Math.max(R, G, B) - Math.min(R, G, B);
  const s = (1 + g.saturation) * (1 + g.vibrance * (1 - clamp(sat * 1.5)));
  return [clamp(L2 + (R - L2) * s), clamp(L2 + (G - L2) * s), clamp(L2 + (B - L2) * s)];
}

export const GRADE_SIZE = 33;

const bakeCache = new Map<string, Lut>();

/** The whole grade as one LUT. Cached by settings, so dragging a slider back is instant. */
export function bakeGrade(g: ColorGrade, user?: Lut, size = GRADE_SIZE): Lut {
  const key = JSON.stringify([g, size, user ? user.size + ':' + user.data.length + ':' + user.data[user.data.length >> 1] : 0]);
  const hit = bakeCache.get(key);
  if (hit) return hit;
  const data = new Float32Array(size ** 3 * 3);
  const n = size - 1;
  let o = 0;
  for (let bi = 0; bi < size; bi++)
    for (let gi = 0; gi < size; gi++)
      for (let ri = 0; ri < size; ri++) {
        const [r, gg, b] = gradePixel(g, user, ri / n, gi / n, bi / n);
        data[o++] = r;
        data[o++] = gg;
        data[o++] = b;
      }
  const lut = { size, data };
  if (bakeCache.size > 40) bakeCache.clear();
  bakeCache.set(key, lut);
  return lut;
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
