// After Effects style 3D layers and the one comp Camera that sees all of them.
// A 3D layer is placed in 3D (X, Y, Z position; X, Y, Z rotation); the project's Camera (Position X / Y / Z,
// Point of Interest, Pan / Tilt / Roll, Zoom in mm, all with keyframes) looks at them. Without a camera it is
// After Effects' default 50 mm camera (zoom = 1.3889 × frame width) looking at the frame centre.
// One 4×4 matrix per layer drives both the preview (CSS matrix3d) and the export (FFmpeg perspective corners).
import type { Clip } from './types';
import { transformAt, uses3d } from './keyframes';
import { camAt, camKeys, LENS, setCam, type Camera3D, type CamProp, type CamValues } from './camera3d';
import type { Keyframe } from './types';

/** Camera distance (zoom) as a multiple of frame width: After Effects' default 50 mm camera. */
export const ZOOM = 1.38889;

export const is3d = (c: Clip) => uses3d(c);

type M4 = number[]; // column-major, like CSS matrix3d
type V3 = [number, number, number];

const mul = (a: M4, b: M4): M4 => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const apply = (m: M4, x: number, y: number, z: number): V3 => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];
const T = (x: number, y: number, z: number): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const S = (x: number, y: number, z: number): M4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
// The CSS rotate functions (y down, z towards the viewer).
const RX = (d: number): M4 => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
const RY = (d: number): M4 => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
const RZ = (d: number): M4 => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

type LayerPose = { x: number; y: number; rotation: number; z?: number; rx?: number; ry?: number; flip?: boolean };

/** Where the camera is (world, After Effects axes: x right, y down, z away from the viewer). */
export function cameraPos(v: CamValues, W: number, H: number): V3 {
  return [v.x * W, v.y * H, -ZOOM * W + v.z * W];
}

/**
 * World → screen space of the preview's CSS: x right, y down, z towards the viewer, who sits at z = p
 * (p = the CSS perspective). Without a camera: the default 50 mm camera.
 */
export function compView(cam: CamValues | undefined, poi: boolean, W: number, H: number): { view: M4; p: number } {
  const D = ZOOM * W;
  if (!cam) return { view: S(1, 1, -1), p: D };
  const pos = cameraPos(cam, W, H);
  let yaw = 0, pitch = 0;
  if (poi) {
    const f = norm([-pos[0], -pos[1], -pos[2]]); // looking at the frame centre (0, 0, 0)
    yaw = Math.atan2(f[0], f[2]);
    pitch = Math.asin(Math.max(-1, Math.min(1, -f[1])));
  }
  const r = Math.PI / 180;
  yaw += cam.pan * r;
  pitch += cam.tilt * r;
  const fwd: V3 = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const r0 = norm(cross([0, 1, 0], fwd));
  const d0 = cross(fwd, r0);
  const [s, c] = [Math.sin(cam.roll * r), Math.cos(cam.roll * r)];
  const right: V3 = [r0[0] * c + d0[0] * s, r0[1] * c + d0[1] * s, r0[2] * c + d0[2] * s];
  const down: V3 = [d0[0] * c - r0[0] * s, d0[1] * c - r0[1] * s, d0[2] * c - r0[2] * s];
  const p = (Math.max(1, cam.zoom) / LENS) * D;
  // X = right·(P−pos), Y = down·(P−pos), Z = p − fwd·(P−pos)
  const view: M4 = [
    right[0], down[0], -fwd[0], 0,
    right[1], down[1], -fwd[1], 0,
    right[2], down[2], -fwd[2], 0,
    -dot(right, pos), -dot(down, pos), p + dot(fwd, pos), 1,
  ];
  return { view, p };
}

/** The layer's own frame (centred, frame px, CSS axes) → world. */
function model(t: LayerPose, W: number, H: number): M4 {
  let m = mul(T(t.x * W, t.y * H, (t.z ?? 0) * W), S(1, 1, -1));
  m = mul(m, mul(RX(t.rx ?? 0), mul(RY(t.ry ?? 0), RZ(t.rotation))));
  return t.flip ? mul(m, S(-1, 1, 1)) : m;
}

/** The full matrix of a layer (layer → preview space) and the perspective it is seen with. */
export function layerMatrix(t: LayerPose, cam: CamValues | undefined, poi: boolean, W: number, H: number) {
  const { view, p } = compView(cam, poi, W, H);
  return { m: mul(view, model(t, W, H)), p };
}

/** Screen position (frame px) of a point of the layer (u, v px from its centre). */
function onScreen(m: M4, p: number, u: number, v: number, W: number, H: number) {
  const [X, Y, Z] = apply(m, u, v, 0);
  const k = p / Math.max(p * 0.05, p - Z);
  return { x: W / 2 + X * k, y: H / 2 + Y * k };
}

/** Where a lw × lh layer's four corners land in the frame (px): top-left, top-right, bottom-left, bottom-right. */
export function corners3d(t: LayerPose, lw: number, lh: number, W: number, H: number, cam?: CamValues, poi = true) {
  const { m, p } = layerMatrix(t, cam, poi, W, H);
  return ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([ux, uy]) => onScreen(m, p, (ux * lw) / 2, (uy * lh) / 2, W, H));
}

/** How far in front of the camera the layer's centre is (frame px); small or negative = at or behind the camera. */
export function layerDepth(t: LayerPose, cam: CamValues | undefined, poi: boolean, W: number, H: number): number {
  const { m, p } = layerMatrix(t, cam, poi, W, H);
  return p - m[14];
}

/**
 * Focus blur (depth of field): how soft the layer is, as a blur radius in frame px. Things at the focus
 * distance are sharp; the further in front or behind, the softer. `blur` 100 = strong, 0 = off.
 */
export function layerBlur(t: LayerPose, cam: CamValues | undefined, poi: boolean, W: number, H: number): number {
  if (!cam || !(cam.blur > 0)) return 0;
  const d = layerDepth(t, cam, poi, W, H);
  if (d <= 1) return 0;
  const focus = Math.max(0.05, cam.focus) * W;
  return (cam.blur / 100) * 0.03 * W * (Math.abs(d - focus) / d) * (Math.max(1, cam.zoom) / LENS);
}

/** The camera's values at timeline time T (none = the default camera). */
export const compCamAt = (cam: Camera3D | undefined, T: number): CamValues | undefined => (cam ? camAt(cam, T) : undefined);

/**
 * Preview CSS for a 3D layer: put it inside a wrapper with `perspective: p·k px` (perspective-origin at the
 * frame centre) and give the layer this transform (left / top at 50%). k = preview px per frame px.
 */
export function layer3dCss(t: LayerPose, cam: CamValues | undefined, poi: boolean, W: number, H: number, k: number) {
  const { m, p } = layerMatrix(t, cam, poi, W, H);
  const css = m.map((v, i) => (i >= 12 && i <= 14 ? v * k : v));
  return { transform: `translate(-50%, -50%) matrix3d(${css.map((v) => +v.toFixed(6)).join(',')})`, perspective: p * k };
}

const f = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** Keep only the points a straight line between neighbours can't stand in for (within `tol`). */
function simplify(v: number[], tol: number): number[] {
  const keep = new Set([0, v.length - 1]);
  const walk = (a: number, b: number) => {
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const line = v[a] + ((v[b] - v[a]) * (i - a)) / (b - a);
      const e = Math.abs(v[i] - line);
      if (e > worst) { worst = e; at = i; }
    }
    if (worst > tol) { keep.add(at); walk(a, at); walk(at, b); }
  };
  if (v.length > 2) walk(0, v.length - 1);
  return [...keep].sort((a, b) => a - b);
}

/** A per-frame value as an FFmpeg expression of the frame number F: straight lines between the kept frames. */
export function framesExpr(v: number[], F: string, tol = 0.15): string {
  const idx = simplify(v, tol);
  if (idx.length === 1 || idx.every((i) => Math.abs(v[i] - v[idx[0]]) <= tol)) return f(v[idx[0]]);
  const seg = (j: number) => {
    const a = idx[j], b = idx[j + 1];
    return `${f(v[a])}+${f((v[b] - v[a]) / (b - a))}*(${F}-${a})`;
  };
  // Balanced tree of ifs so long clips don't nest deeply.
  const tree = (lo: number, hi: number): string => (lo === hi ? seg(lo) : (() => {
    const mid = (lo + hi + 1) >> 1;
    return `if(lt(${F},${idx[mid]}),${tree(lo, mid - 1)},${tree(mid, hi)})`;
  })());
  return tree(0, idx.length - 2);
}

/**
 * FFmpeg filters that place a layer picture in 3D on a W × H frame, seen through the comp camera (overlay it at 0,0).
 * The picture is `iw × ih` px and shows the layer at scale `smax`. Corners are worked out for every frame here,
 * with the same matrix as the preview, then written as straight pieces. A 2 px clear border keeps the edges clean.
 */
export function perspective3d(c: Clip, iw: number, ih: number, smax: number, W: number, H: number, fps: number, cam?: Camera3D, len?: number, addFile?: (text: string) => number, tag = 'b'): string[] {
  const pw = iw + 4, ph = ih + 4;
  const frames = Math.max(1, Math.ceil((len ?? c.out - c.in) * fps - 1e-6)) + 1;
  const xs: number[][] = [[], [], [], []], ys: number[][] = [[], [], [], []];
  const blur: number[] = [];
  for (let i = 0; i < frames; i++) {
    const T = c.start + i / fps;
    const t = transformAt(c, T);
    const k = Math.max(0.001, t.scale) / smax;
    const cv = compCamAt(cam, T);
    const poi = cam?.poi ?? true;
    // A layer at or behind the camera is not seen (a tiny square off the frame).
    const behind = layerDepth(t, cv, poi, W, H) < ZOOM * W * 0.02;
    const pts = behind ? [{ x: -20, y: -20 }, { x: -19, y: -20 }, { x: -20, y: -19 }, { x: -19, y: -19 }] : corners3d(t, pw * k, ph * k, W, H, cv, poi);
    pts.forEach((q, j) => { xs[j].push(q.x); ys[j].push(q.y); });
    blur.push(behind ? 0 : layerBlur(t, cv, poi, W, H));
  }
  const F = `min(in-1,${frames - 1})`; // perspective counts frames from 1; the stream starts at the clip start
  const xy = [0, 1, 2, 3].map((j) => `x${j}='${framesExpr(xs[j], F)}':y${j}='${framesExpr(ys[j], F)}'`).join(':');
  // Focus blur after the camera, in frame px: one value, or one per frame from a command file.
  const most = Math.max(...blur);
  const soft: string[] = [];
  if (most > 0.3) {
    if (Math.max(...blur) - Math.min(...blur) < 0.2 || !addFile) soft.push(`gblur=sigma=${f(most)}`);
    else {
      const target = `gblur@${tag}`;
      const idx = addFile(blur.map((v, i) => `${f(i / fps)} ${target} sigma ${f(v)};`).join('\n') + '\n');
      soft.push(`sendcmd=f=t${idx}.txt`, `${target}=sigma=${f(blur[0])}`);
    }
  }
  return [
    `pad=${pw}:${ph}:2:2:color=black@0`,
    `scale=${W}:${H}:flags=bicubic`,
    `perspective=${xy}:sense=destination:eval=frame`,
    ...soft,
  ];
}

// ---- Camera moves (presets): one click makes the keyframes ------------------------------------

export type CamMove = 'dollyIn' | 'dollyOut' | 'orbitL' | 'orbitR' | 'craneUp' | 'craneDown' | 'flyIn' | 'dutch' | 'pushPan' | 'lensZoom' | 'rackFocus';
export const CAM_MOVES: { id: CamMove; label: string; hint: string }[] = [
  { id: 'dollyIn', label: 'Dolly In', hint: 'Camera aage badhta hai (layers paas aati hain)' },
  { id: 'dollyOut', label: 'Dolly Out', hint: 'Camera peeche hat-ta hai' },
  { id: 'orbitL', label: 'Orbit Left', hint: 'Camera frame ke beech ke chaaron taraf left ghoomta hai' },
  { id: 'orbitR', label: 'Orbit Right', hint: 'Camera right ghoomta hai' },
  { id: 'craneUp', label: 'Crane Up', hint: 'Camera upar uthta hai, neeche dekhta hua' },
  { id: 'craneDown', label: 'Crane Down', hint: 'Camera neeche aata hai, upar dekhta hua' },
  { id: 'flyIn', label: 'Fly In', hint: 'Camera tezi se andar ghusta hai (layers ke beech se)' },
  { id: 'dutch', label: 'Dutch Roll', hint: 'Camera thoda tircha (roll) hota hai, thoda aage badhte hue' },
  { id: 'pushPan', label: 'Push + Pan', hint: 'Aage badhte hue right ghoomna: filmy reveal' },
  { id: 'lensZoom', label: 'Lens Zoom', hint: 'Camera wahin, lens zoom (50 se 90 mm): perspective nahi badalta' },
  { id: 'rackFocus', label: 'Rack Focus', hint: 'Focus paas se door jaata hai (Focus blur on karke)' },
];

/** Replace a property's keys inside [a, b] with these. */
function putKeys(cam: Camera3D, p: CamProp, a: number, b: number, keys: Keyframe[]): Camera3D {
  const outside = camKeys(cam, p).filter((k) => k.t < a - 1e-6 || k.t > b + 1e-6);
  return { ...cam, keys: { ...cam.keys, [p]: [...outside, ...keys].sort((x, y) => x.t - y.t) } };
}

/** Make a camera move from time T0, `dur` seconds long, starting from where the camera is then. */
export function applyCamMove(cam: Camera3D, move: CamMove, T0: number, dur: number, W: number, H: number): Camera3D {
  const v = camAt(cam, T0);
  const T1 = T0 + Math.max(0.2, dur);
  const two = (c: Camera3D, p: CamProp, to: number) => putKeys(c, p, T0, T1, [{ t: T0, v: v[p], ease: 'inout' }, { t: T1, v: to, ease: 'inout' }]);
  let c = cam;
  switch (move) {
    case 'dollyIn': return two(c, 'z', v.z + 0.45);
    case 'dollyOut': return two(c, 'z', v.z - 0.6);
    case 'flyIn': return two(c, 'z', v.z + 1.15);
    case 'craneUp': c = two(c, 'y', v.y - 0.35); return c.poi ? c : two(c, 'tilt', v.tilt - 12);
    case 'craneDown': c = two(c, 'y', v.y + 0.35); return c.poi ? c : two(c, 'tilt', v.tilt + 12);
    case 'dutch': c = two(c, 'roll', v.roll + 12); return two(c, 'z', v.z + 0.15);
    case 'pushPan': c = two(c, 'z', v.z + 0.35); return two(c, 'pan', v.pan + 12);
    case 'lensZoom': return two(c, 'zoom', Math.min(200, v.zoom * 1.8));
    case 'rackFocus': {
      c = v.blur > 0 ? c : setCam(c, 'blur', T0, 60);
      return two(c, 'focus', v.focus + 1.2);
    }
    case 'orbitL':
    case 'orbitR': {
      // Around the frame centre on an eased arc: keys along the circle so the distance stays the same.
      const D = ZOOM * W;
      const pos = [v.x * W, v.y * H, -D + v.z * W];
      const r = Math.hypot(pos[0], pos[2]) || D;
      const yaw0 = Math.atan2(pos[0], -pos[2]);
      const turn = (move === 'orbitL' ? -1 : 1) * (Math.PI / 5);
      const n = 8;
      const xs: Keyframe[] = [], zs: Keyframe[] = [];
      for (let i = 0; i <= n; i++) {
        const s = i / n;
        const e = s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;
        const yaw = yaw0 + turn * e;
        const t = T0 + (T1 - T0) * s;
        xs.push({ t, v: (r * Math.sin(yaw)) / W, ease: 'linear' });
        zs.push({ t, v: (D - r * Math.cos(yaw)) / W, ease: 'linear' });
      }
      c = putKeys(c, 'x', T0, T1, xs);
      c = putKeys(c, 'z', T0, T1, zs);
      return c.poi ? c : { ...c, poi: true };
    }
  }
}
