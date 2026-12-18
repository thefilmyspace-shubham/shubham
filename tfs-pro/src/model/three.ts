// After Effects style 3D layer: a flat layer placed in 3D (X, Y, Z position; X, Y, Z rotation) and seen
// through the default comp camera (50 mm: zoom = 1.3889 × frame width, looking at the frame centre).
// The same maths drives the preview (CSS 3D, see layer3dCss) and the export (FFmpeg perspective corners).
import { Clip, Transform } from './types';
import { ffExpr, isAnimated } from './keyframes';

/** Camera distance (zoom) as a multiple of frame width: After Effects' default 50 mm camera. */
export const ZOOM = 1.38889;

export const is3d = (c: Clip) => !!c.transform.d3;

/** Where the layer's four corners land in the frame (px), for a layer of lw × lh px (at its scale). */
export function corners3d(t: Pick<Transform, 'x' | 'y' | 'rotation'> & Partial<Transform>, lw: number, lh: number, W: number, H: number) {
  const D = ZOOM * W;
  const rad = Math.PI / 180;
  const [sx, cx] = [Math.sin((t.rx ?? 0) * rad), Math.cos((t.rx ?? 0) * rad)];
  const [sy, cy] = [Math.sin((t.ry ?? 0) * rad), Math.cos((t.ry ?? 0) * rad)];
  const [sz, cz] = [Math.sin(t.rotation * rad), Math.cos(t.rotation * rad)];
  return ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([ux, uy]) => {
    const u = (ux * lw) / 2, v = (uy * lh) / 2;
    // CSS order rotateX · rotateY · rotateZ (Z turn first); y down, z towards the viewer.
    const x1 = cz * u - sz * v, y1 = sz * u + cz * v;
    const x2 = x1 * cy, z2 = -x1 * sy;
    const y3 = y1 * cx - z2 * sx, z3 = y1 * sx + z2 * cx;
    const X = x2 + t.x * W, Y = y3 + t.y * H, Z = z3 - (t.z ?? 0) * W;
    const k = D / Math.max(D * 0.05, D - Z);
    return { x: W / 2 + X * k, y: H / 2 + Y * k };
  });
}

/** CSS for the preview: the layer's transform (inside a wrapper with `perspective: ZOOM × frame width`). */
export function layer3dCss(t: Transform): string {
  return `translate(-50%, -50%) translateZ(${-(t.z ?? 0) * 100}cqw) rotateX(${t.rx ?? 0}deg) rotateY(${t.ry ?? 0}deg) rotate(${t.rotation}deg)${t.flip ? ' scaleX(-1)' : ''}`;
}

const f = (v: number) => (Math.round(v * 1e6) / 1e6).toString();

/**
 * FFmpeg filters that place a layer picture in 3D on a W × H frame (overlay it at 0,0).
 * The picture is `iw × ih` px and shows the layer at scale `smax` (a layer drawn on a bigger canvas counts the canvas).
 * A 2 px clear border keeps the edges clean: perspective repeats the edge pixels outside the picture.
 */
export function perspective3d(c: Clip, iw: number, ih: number, smax: number, W: number, H: number, fps: number): string[] {
  const tv = `((in-1)/${fps})`; // perspective counts frames from 1; the stream starts at the clip start
  const p = (prop: 'scale' | 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rotation', k = 1) =>
    isAnimated(c, prop) ? `(${ffExpr(c, prop, tv, 0, k)})` : f(((prop === 'scale' ? c.transform.scale : c.transform[prop]) ?? 0) * k);
  const D = ZOOM * W;
  const rad = Math.PI / 180;
  // Shared values, stored once per expression: 0 sin x, 1 cos x, 2 sin y, 3 cos y, 4 sin z, 5 cos z, 6 scale, 7 x, 8 y, 9 z.
  const head = [
    `st(0,sin(${p('rx', rad)}))`, `st(1,cos(${p('rx', rad)}))`,
    `st(2,sin(${p('ry', rad)}))`, `st(3,cos(${p('ry', rad)}))`,
    `st(4,sin(${p('rotation', rad)}))`, `st(5,cos(${p('rotation', rad)}))`,
    `st(6,max(0.001,${p('scale')})/${f(smax)})`, `st(7,${p('x', W)})`, `st(8,${p('y', H)})`, `st(9,${p('z', W)})`,
  ].join(';');
  const pw = iw + 4, ph = ih + 4;
  const corner = (i: number, ux: number, uy: number) => {
    const u = `(${f((ux * pw) / 2)}*ld(6))`, v = `(${f((uy * ph) / 2)}*ld(6))`;
    const x1 = `(ld(5)*${u}-ld(4)*${v})`, y1 = `(ld(4)*${u}+ld(5)*${v})`;
    const x2 = `(${x1}*ld(3))`, z2 = `(-${x1}*ld(2))`;
    const y3 = `(${y1}*ld(1)-${z2}*ld(0))`, z3 = `(${y1}*ld(0)+${z2}*ld(1))`;
    const k = `(${f(D)}/max(${f(D * 0.05)},${f(D)}-(${z3}-ld(9))))`;
    return `x${i}='${head};${f(W / 2)}+(${x2}+ld(7))*${k}':y${i}='${head};${f(H / 2)}+(${y3}+ld(8))*${k}'`;
  };
  return [
    `pad=${pw}:${ph}:2:2:color=black@0`,
    `scale=${W}:${H}:flags=bicubic`,
    `perspective=${corner(0, -1, -1)}:${corner(1, 1, -1)}:${corner(2, -1, 1)}:${corner(3, 1, 1)}:sense=destination:eval=frame`,
  ];
}
