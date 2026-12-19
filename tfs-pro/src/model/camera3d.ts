// 3D Photo camera, After Effects style: Position X / Y / Z, Pan, Tilt, Roll and Zoom (mm), each with
// keyframes. With "Point of Interest" on, the camera keeps looking at the subject (AE's two-node
// camera), so moving it sideways orbits around the subject; Pan / Tilt turn it further from there.
// World: x right, y up, z into the picture. The photo is 2a × 2 units (a = width / height) at distance 1.
import type { Keyframe } from './types';
import { interp } from './keyframes';
import { cameraAt, type Move3D } from './photo3d';

export type CamProp = 'x' | 'y' | 'z' | 'pan' | 'tilt' | 'roll' | 'zoom' | 'focus' | 'blur';
export const CAM_PROPS: CamProp[] = ['x', 'y', 'z', 'pan', 'tilt', 'roll', 'zoom', 'focus', 'blur'];
export type CamValues = Record<CamProp, number>;

export interface Camera3D {
  base: CamValues;
  /** Keyframes per property; t in seconds from the clip start. */
  keys?: Partial<Record<CamProp, Keyframe[]>>;
  /** Point of Interest: look at the subject while moving. */
  poi: boolean;
  /** Zoom in just enough that the photo's edges never show. */
  autoZoom: boolean;
}

export const LENS = 50; // mm; the photo fills the frame at 50 mm from the start position
/** Focus distance at the start: the frame plane (the comp camera's default distance, × frame width). */
export const FOCUS = 1.38889;
const BASE: CamValues = { x: 0, y: 0, z: 0, pan: 0, tilt: 0, roll: 0, zoom: LENS, focus: FOCUS, blur: 0 };
export const defaultCamera = (): Camera3D => ({ base: { ...BASE }, poi: true, autoZoom: true });

export const camKeys = (cam: Camera3D, p: CamProp): Keyframe[] => cam.keys?.[p] ?? [];
export const camAnimated = (cam: Camera3D, p: CamProp) => camKeys(cam, p).length > 0;

export function camAt(cam: Camera3D, t: number): CamValues {
  const out = { ...BASE, ...cam.base };
  for (const p of CAM_PROPS) {
    const ks = camKeys(cam, p);
    if (ks.length) out[p] = interp(ks, t);
  }
  return out;
}

/** Half a frame at 30 fps: how close the time must be to sit on a keyframe. */
const NEAR = 1 / 60 + 1e-6;
export const camKeyAt = (cam: Camera3D, p: CamProp, t: number) => camKeys(cam, p).findIndex((k) => Math.abs(k.t - t) <= NEAR);

function withKeys(cam: Camera3D, p: CamProp, ks: Keyframe[]): Camera3D {
  const keys = { ...cam.keys, [p]: [...ks].sort((a, b) => a.t - b.t) };
  if (!ks.length) delete keys[p];
  return { ...cam, keys: Object.keys(keys).length ? keys : undefined };
}

/** Change a property at time t: with keyframes it sets (or adds) the key there, like AE with the stopwatch on. */
export function setCam(cam: Camera3D, p: CamProp, t: number, v: number): Camera3D {
  const ks = camKeys(cam, p);
  if (!ks.length) return { ...cam, base: { ...cam.base, [p]: v } };
  const i = camKeyAt(cam, p, t);
  const next = ks.map((k) => ({ ...k }));
  if (i >= 0) next[i].v = v;
  else next.push({ t, v, ease: 'inout' });
  return withKeys(cam, p, next);
}

/** The ◆ button: add a key with the current value, or remove the one under the time. */
export function toggleCamKey(cam: Camera3D, p: CamProp, t: number): Camera3D {
  const ks = camKeys(cam, p);
  const i = camKeyAt(cam, p, t);
  if (i >= 0) {
    const v = ks[i].v;
    const rest = ks.filter((_, j) => j !== i);
    const out = withKeys(cam, p, rest);
    return rest.length ? out : { ...out, base: { ...out.base, [p]: v } };
  }
  return withKeys(cam, p, [...ks, { t, v: camAt(cam, t)[p], ease: 'inout' }]);
}

/** Every key time (any property, or the ones given), sorted, no duplicates. */
export function camKeyTimes(cam: Camera3D, props: CamProp[] = CAM_PROPS): number[] {
  const out: number[] = [];
  for (const p of props) for (const k of camKeys(cam, p)) if (!out.some((x) => Math.abs(x - k.t) < NEAR)) out.push(k.t);
  return out.sort((a, b) => a - b);
}

/** Drop all keyframes (the camera stays where it is at time t). */
export function clearCamKeys(cam: Camera3D, t: number): Camera3D {
  return { ...cam, base: camAt(cam, t), keys: undefined };
}

// ---- Seeing through the camera --------------------------------------------------------------

type V3 = [number, number, number];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface CamView {
  /** Camera position. */
  pos: V3;
  /** Right, up and forward axes. */
  right: V3;
  up: V3;
  fwd: V3;
  /** Lens: 1 at 50 mm. */
  m: number;
}

/** Camera axes for these values; `focus` is how far the subject is (the Point of Interest). */
export function viewOf(v: CamValues, focus: number, poi: boolean): CamView {
  const pos: V3 = [v.x, v.y, v.z];
  let yaw = 0, pitch = 0;
  if (poi) {
    const f = norm([-v.x, -v.y, focus - v.z]);
    yaw = Math.atan2(f[0], f[2]);
    pitch = Math.asin(Math.max(-1, Math.min(1, f[1])));
  }
  const r = Math.PI / 180;
  yaw += v.pan * r;
  pitch += v.tilt * r;
  const fwd: V3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const r0 = norm(cross([0, 1, 0], fwd));
  const u0 = cross(fwd, r0);
  const [s, c] = [Math.sin(v.roll * r), Math.cos(v.roll * r)];
  const right: V3 = [r0[0] * c - u0[0] * s, r0[1] * c - u0[1] * s, r0[2] * c - u0[2] * s];
  const up: V3 = [u0[0] * c + r0[0] * s, u0[1] * c + r0[1] * s, u0[2] * c + r0[2] * s];
  return { pos, right, up, fwd, m: Math.max(0.05, v.zoom) / LENS };
}

/** Where a photo point lands on screen (-1 … 1): u, v across the photo (-1 … 1), d its distance, a = width / height. */
export function seen(u: number, v: number, d: number, view: CamView, a: number, zoom = 1) {
  const q: V3 = [u * a * d - view.pos[0], v * d - view.pos[1], d - view.pos[2]];
  const z = Math.max(0.01, dot(q, view.fwd));
  const k = (view.m * zoom) / z;
  return { x: (dot(q, view.right) * k) / a, y: dot(q, view.up) * k, z };
}

/** Extra zoom that keeps the photo's edges out of the frame for the whole clip (1 = none needed, at most 3). */
export function camOverscan(cam: Camera3D, seconds: number, depth: number, focus: number, a: number): number {
  if (!cam.autoZoom) return 1;
  let need = 1;
  const times = new Set([...Array.from({ length: 25 }, (_, i) => (seconds * i) / 24), ...camKeyTimes(cam)]);
  for (const t of times) {
    const view = viewOf(camAt(cam, t), focus, cam.poi);
    for (const d of [1, 1 + depth]) {
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const p = seen(u, v, d, view, a);
        if (u) need = Math.max(need, 1 / Math.max(1e-3, p.x * u));
        if (v) need = Math.max(need, 1 / Math.max(1e-3, p.y * v));
      }
    }
  }
  return Math.min(need, 3) * 1.005;
}

// ---- Presets: a starting move, made of keyframes you can change -------------------------------

/** The quick moves as camera keyframes. `focus` is the subject's distance (for Vertigo). */
export function presetCamera(move: Move3D, amount: number, seconds: number, focus = 1.3): Camera3D {
  const cam = defaultCamera();
  const T = Math.max(0.1, seconds);
  if (move === 'orbit') {
    const n = 8;
    const keys: Partial<Record<CamProp, Keyframe[]>> = { x: [], y: [], z: [] };
    for (let i = 0; i <= n; i++) {
      const c = cameraAt(move, amount, i / n);
      const t = (T * i) / n;
      keys.x!.push({ t, v: c.x, ease: 'linear' });
      keys.y!.push({ t, v: c.y, ease: 'linear' });
      keys.z!.push({ t, v: c.z, ease: 'linear' });
    }
    return { ...cam, keys };
  }
  const a = cameraAt(move, amount, 0);
  const b = cameraAt(move, amount, 1);
  const keys: Partial<Record<CamProp, Keyframe[]>> = {};
  for (const p of ['x', 'y', 'z'] as const) {
    if (Math.abs(a[p] - b[p]) > 1e-9) keys[p] = [{ t: 0, v: a[p], ease: 'inout' }, { t: T, v: b[p], ease: 'inout' }];
    else cam.base[p] = a[p];
  }
  if (move === 'vertigo') {
    // Dolly back while zooming in: the subject keeps its size, the background grows.
    keys.zoom = [{ t: 0, v: LENS * (focus - a.z) / focus, ease: 'inout' }, { t: T, v: LENS * (focus - b.z) / focus, ease: 'inout' }];
  }
  return { ...cam, keys };
}
