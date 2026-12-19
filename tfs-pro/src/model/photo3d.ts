// 3D Photo: a still photo becomes a short clip with a real camera move. A depth model says how far
// each pixel is; the photo is laid on a mesh at those depths and a virtual camera moves through it,
// so near things slide more than far things (parallax), like CapCut's 3D Zoom but with more moves.
// Everything here is plain maths, shared by the live preview and the render.
import type { MediaItem, Project } from './types';

export type Move3D = 'push' | 'pull' | 'left' | 'right' | 'up' | 'down' | 'orbit' | 'vertigo';

export interface Photo3D {
  /** The photo this clip was made from (media id), for "Wapas photo" and making it again. */
  source: string;
  move: Move3D;
  /** How far the camera travels, 0.5 – 2. */
  amount: number;
  /** How deep the scene is, 0.2 – 1.5 (more = stronger parallax, more stretching at edges). */
  depth: number;
  /** The After Effects style camera with keyframes (older clips have only move + amount). */
  camera?: import('./camera3d').Camera3D;
}

export const MOVES: { id: Move3D; label: string; hint: string }[] = [
  { id: 'push', label: 'Andar (push in)', hint: 'Camera aage jaata hai: paas wali cheezein tez badi hoti hain' },
  { id: 'pull', label: 'Bahar (pull out)', hint: 'Camera peeche aata hai' },
  { id: 'left', label: 'Left slide', hint: 'Camera left se right: subject wahin, background khiskta hai' },
  { id: 'right', label: 'Right slide', hint: 'Camera right se left' },
  { id: 'up', label: 'Upar', hint: 'Camera neeche se upar uthta hai' },
  { id: 'down', label: 'Neeche', hint: 'Camera upar se neeche' },
  { id: 'orbit', label: 'Ghoomna (orbit)', hint: 'Subject ke aas-paas chhota sa chakkar' },
  { id: 'vertigo', label: 'Vertigo (dolly zoom)', hint: 'Subject same size rehta hai, background bada hota jaata hai (filmy shock wala shot)' },
];

export const DEFAULT_3D = { move: 'push' as Move3D, amount: 1, depth: 0.6 };

/** Slow start, slow end. */
export const ease = (s: number) => {
  const x = Math.min(1, Math.max(0, s));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/** Camera position at s (0 – 1 through the clip). x right, y up, z forward into the scene. */
export function cameraAt(move: Move3D, amount: number, s: number): { x: number; y: number; z: number } {
  const e = ease(s);
  const a = amount;
  switch (move) {
    case 'push': return { x: 0, y: 0, z: 0.22 * a * e };
    case 'pull': return { x: 0, y: 0, z: 0.22 * a * (e - 1) };
    case 'left': return { x: 0.08 * a * (2 * e - 1), y: 0, z: 0.03 * a * e };
    case 'right': return { x: -0.08 * a * (2 * e - 1), y: 0, z: 0.03 * a * e };
    case 'up': return { x: 0, y: 0.07 * a * (2 * e - 1), z: 0.03 * a * e };
    case 'down': return { x: 0, y: -0.07 * a * (2 * e - 1), z: 0.03 * a * e };
    case 'orbit': {
      const t = 2 * Math.PI * s;
      return { x: 0.06 * a * Math.sin(t), y: 0.03 * a * (1 - Math.cos(t)) / 2, z: 0.04 * a * (1 - Math.cos(t)) / 2 };
    }
    case 'vertigo': return { x: 0, y: 0, z: -0.45 * a * e };
  }
}

/** Distance of a pixel from the photo's camera: the nearest thing at 1, the farthest at 1 + depth. */
export const distanceOf = (near: number, depth: number) => 1 + (1 - near) * depth;

/**
 * Where a point of the scene lands on screen (-1 … 1), seen from camera c.
 * u, v: where it was in the photo (-1 … 1); d: its distance; focus: distance of the plane that stays put;
 * zoom: extra magnification (to hide the photo's edges). Vertigo keeps the focus plane the same size.
 */
export function project(u: number, v: number, d: number, c: { x: number; y: number; z: number }, focus: number, zoom: number, move: Move3D) {
  const qz = d - c.z;
  const m = zoom * (move === 'vertigo' ? (focus - c.z) / focus : 1);
  // Lens shift: points on the focus plane stay where they were; nearer ones move against the camera, farther with it.
  const k = focus - c.z;
  return {
    x: (m * (u * d - c.x)) / qz + (m * c.x) / k,
    y: (m * (v * d - c.y)) / qz + (m * c.y) / k,
    z: qz,
  };
}

/** The smallest zoom that keeps the photo's edges out of the frame for the whole move. */
export function overscan(move: Move3D, amount: number, depth: number, focus: number): number {
  let need = 1;
  for (let i = 0; i <= 24; i++) {
    const c = cameraAt(move, amount, i / 24);
    for (const d of [1, 1 + depth]) {
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const p = project(u, v, d, c, focus, 1, move);
        if (u) need = Math.max(need, 1 / Math.max(1e-3, p.x * u));
        if (v) need = Math.max(need, 1 / Math.max(1e-3, p.y * v));
      }
    }
  }
  return Math.min(need, 3) * 1.005;
}

/** The value below which `q` of the numbers lie. */
export function percentile(a: ArrayLike<number>, q: number): number {
  const s = Float32Array.from(a).sort();
  if (!s.length) return 0;
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

/**
 * The depth model's answer (bigger = nearer) to a clean nearness map 0 – 1:
 * outliers cut, near things grown by a pixel or two (so a person's edge stays on the person, not
 * stretched into the background), then softened so the mesh has no cliffs.
 */
export function cleanDepth(raw: ArrayLike<number>, w: number, h: number, grow = 2, soften = 2): Float32Array {
  const lo = percentile(raw, 0.01);
  const hi = percentile(raw, 0.99);
  const span = hi - lo || 1;
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, (raw[i] - lo) / span));
  const pass = (src: Float32Array, r: number, horizontal: boolean, f: (acc: number, v: number) => number, start: number, avg: boolean) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let acc = start;
        let n = 0;
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + k)) : x;
          const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + k));
          acc = f(acc, src[yy * w + xx]);
          n++;
        }
        out[y * w + x] = avg ? acc / n : acc;
      }
    }
    return out;
  };
  if (grow > 0) {
    a = pass(a, grow, true, Math.max, 0, false);
    a = pass(a, grow, false, Math.max, 0, false);
  }
  if (soften > 0) {
    a = pass(a, soften, true, (s, v) => s + v, 0, true);
    a = pass(a, soften, false, (s, v) => s + v, 0, true);
  }
  return a;
}

/** The plane that stays still: the main subject (the nearer part of the picture). */
export function focusOf(near: ArrayLike<number>, depth: number): number {
  return distanceOf(percentile(near, 0.8), depth);
}

/** Size the depth model reads: about 518 px on the long side, both sides a multiple of 14. */
export function modelSize(w: number, h: number, long = 518): { w: number; h: number } {
  const k = long / Math.max(w, h);
  const r = (x: number) => Math.max(14, Math.round((x * k) / 14) * 14);
  return { w: r(w), h: r(h) };
}

/** Size of the made video: the photo's own shape, at most `long` px, even numbers (H.264 needs them). */
export function renderSize(w: number, h: number, long = 1920): { w: number; h: number } {
  const k = Math.min(1, long / Math.max(w, h));
  const e = (x: number) => Math.max(2, Math.round((x * k) / 2) * 2);
  return { w: e(w), h: e(h) };
}

/** How many frames the made clip needs. */
export const frameCount = (seconds: number, fps: number) => Math.max(2, Math.round(seconds * fps));

/** Swap the photo clip for the made video (or replace an earlier 3D video of it). */
export function apply3d(p: Project, clipId: string, video: MediaItem, photo3d: Photo3D): Project {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c) return p;
  const seconds = (c.out - c.in) / (c.speed || 1);
  const media = p.media.some((m) => m.id === video.id) ? p.media : [...p.media, video];
  return {
    ...p,
    media,
    clips: p.clips.map((x) => (x.id === clipId ? { ...x, mediaId: video.id, in: 0, out: Math.min(seconds, video.duration || seconds), speed: 1, photo3d } : x)),
  };
}

/** Back to the plain photo, same place and length. */
export function remove3d(p: Project, clipId: string): Project {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c?.photo3d) return p;
  const seconds = (c.out - c.in) / (c.speed || 1);
  return { ...p, clips: p.clips.map((x) => (x.id === clipId ? { ...x, mediaId: c.photo3d!.source, in: 0, out: seconds, speed: 1, photo3d: undefined } : x)) };
}
