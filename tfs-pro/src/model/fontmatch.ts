// Font Finder: which font is in this picture? The user crops the text and types what it says; every
// font is drawn with that text, and the ink shapes are compared (overlap after both are fitted to the
// same box, and how wide the text runs). No AI and no internet: it can only pick fonts this computer has.

export interface Ink {
  /** 1 where there is ink, w × h. */
  mask: Uint8Array;
  w: number;
  h: number;
}

/** Brightness 0..255 of RGBA pixels. */
export function luminance(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return out;
}

/**
 * Ink of a picture of text: the background is the median of the border, ink is what differs from it
 * enough (Otsu's threshold on the difference). Cropped to the ink; null when there is none.
 */
export function inkOf(lum: Float32Array, w: number, h: number): Ink | null {
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(lum[x], lum[(h - 1) * w + x]);
  for (let y = 0; y < h; y++) border.push(lum[y * w], lum[y * w + w - 1]);
  border.sort((a, b) => a - b);
  const bg = border[border.length >> 1];
  const diff = new Uint8Array(w * h);
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < w * h; i++) {
    diff[i] = Math.min(255, Math.round(Math.abs(lum[i] - bg)));
    hist[diff[i]]++;
  }
  // Otsu: the split that best separates background from ink.
  const total = w * h;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, thr = 40;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  thr = Math.max(thr, 24);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (diff[y * w + x] > thr) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const mask = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) mask[y * cw + x] = diff[(y + y0) * w + x + x0] > thr ? 1 : 0;
  return { mask, w: cw, h: ch };
}

/** Ink coverage resampled to W × H (each cell: the share of ink pixels in it). */
export function fit(ink: Ink, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H);
  for (let Y = 0; Y < H; Y++)
    for (let X = 0; X < W; X++) {
      const xa = Math.floor((X * ink.w) / W), xb = Math.max(xa + 1, Math.floor(((X + 1) * ink.w) / W));
      const ya = Math.floor((Y * ink.h) / H), yb = Math.max(ya + 1, Math.floor(((Y + 1) * ink.h) / H));
      let s = 0;
      for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) s += ink.mask[y * ink.w + x];
      out[Y * W + X] = s / ((xb - xa) * (yb - ya));
    }
  return out;
}

/** 0..1: how alike two inks are (shape overlap, times how close their width / height ratios are). */
export function inkScore(target: Ink, cand: Ink): number {
  const H = 40;
  const W = Math.max(8, Math.min(400, Math.round((H * target.w) / target.h)));
  const a = fit(target, W, H), b = fit(cand, W, H);
  let inter = 0, union = 0;
  for (let i = 0; i < a.length; i++) {
    inter += Math.min(a[i], b[i]);
    union += Math.max(a[i], b[i]);
  }
  const overlap = union ? inter / union : 0;
  const ratio = Math.abs(Math.log((cand.w / cand.h) / (target.w / target.h)));
  return overlap * Math.exp(-2.5 * ratio);
}
