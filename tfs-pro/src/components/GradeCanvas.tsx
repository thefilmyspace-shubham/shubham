import { useEffect, useRef } from 'react';
import { Lut } from '../model/color';
import { FxFrame, NO_FX } from '../model/effects';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D img; uniform float split; uniform float count;
// Grade steps (power windows): each step is a LUT, mixed in through its window's picture when it has one.
uniform sampler3D lut0; uniform sampler3D lut1; uniform sampler3D lut2; uniform sampler3D lut3;
uniform sampler2D mask0; uniform sampler2D mask1; uniform sampler2D mask2; uniform sampler2D mask3;
uniform vec4 n; uniform vec4 useMask; uniform vec2 off0; uniform vec2 off1; uniform vec2 off2; uniform vec2 off3;
// Effects (see model/effects.ts): sizes are fractions of the clip's height (asp.x turns them into width units).
uniform vec2 asp; uniform vec2 size; uniform vec3 shake; uniform float pixel; uniform float blur; uniform float sharp;
uniform vec3 shift; uniform float glow; uniform float glowSigma; uniform float leak; uniform vec4 leakC;
uniform float sepia; uniform float bright; uniform float vig; uniform vec2 scan; uniform float grain; uniform float seed;
in vec2 uv; out vec4 o;
// Sample at texel centres so 0 and 1 hit the first and last LUT entries (like FFmpeg's lut3d).
vec3 look(sampler3D l, float size, vec3 c) { return texture(l, (clamp(c, 0.0, 1.0) * (size - 1.0) + 0.5) / size).rgb; }
vec3 step1(vec3 c, sampler3D l, float size, sampler2D m, float has, vec2 off, vec2 p) {
  vec3 g = look(l, size, c);
  return has > 0.5 ? mix(c, g, texture(m, p - off).r) : g;
}
vec3 graded(vec2 p) {
  vec3 c = texture(img, p).rgb;
  if (count > 0.5) c = step1(c, lut0, n.x, mask0, useMask.x, off0, p);
  if (count > 1.5) c = step1(c, lut1, n.y, mask1, useMask.y, off1, p);
  if (count > 2.5) c = step1(c, lut2, n.z, mask2, useMask.z, off2, p);
  if (count > 3.5) c = step1(c, lut3, n.w, mask3, useMask.w, off3, p);
  return c;
}
// Output position -> source position: pixelate blocks, then the shake crop.
vec2 geo(vec2 p) {
  if (pixel > 0.0) { vec2 b = vec2(pixel * asp.x, pixel); p = (floor(p / b) + 0.5) * b; }
  return (p - 0.5) * (1.0 - 2.0 * shake.z) + 0.5 + shake.xy;
}
vec3 base(vec2 p) {
  vec3 c;
  if (blur > 0.0) {
    vec3 acc = vec3(0.0); float ws = 0.0;
    for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) {
      vec2 d = vec2(float(i), float(j)) * 0.75;
      float w = exp(-dot(d, d) * 0.5);
      acc += w * graded(geo(p + d * blur * vec2(asp.x, 1.0))); ws += w;
    }
    c = acc / ws;
  } else c = graded(geo(p));
  if (sharp > 0.0) {
    vec2 e = vec2(2.0 / size.x, 2.0 / size.y);
    vec3 b = (graded(geo(p + vec2(e.x, 0.0))) + graded(geo(p - vec2(e.x, 0.0))) + graded(geo(p + vec2(0.0, e.y))) + graded(geo(p - vec2(0.0, e.y)))) * 0.25;
    c = c + sharp * 0.5 * (c - b);
  }
  return c;
}
float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
void main() {
  vec4 src = texture(img, uv);
  if (uv.x < split) { o = src; return; }
  vec3 c;
  if (shift == vec3(0.0)) c = base(uv);
  else {
    // Colour split / glitch: each channel moved sideways, wrapping round like FFmpeg's rgbashift edge=wrap.
    c = vec3(base(vec2(fract(uv.x - shift.x), uv.y)).r, base(vec2(fract(uv.x - shift.y), uv.y)).g, base(vec2(fract(uv.x - shift.z), uv.y)).b);
  }
  if (glow > 0.0) {
    vec3 acc = vec3(0.0); float ws = 0.0;
    for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) {
      vec2 d = vec2(float(i), float(j));
      float w = exp(-dot(d, d) * 0.5);
      vec3 h = graded(geo(uv + d * glowSigma * vec2(asp.x, 1.0)));
      acc += w * clamp((h - 0.55) / 0.45, 0.0, 1.0); ws += w;
    }
    vec3 g = acc / ws;
    c = mix(c, 1.0 - (1.0 - c) * (1.0 - g), glow);
  }
  if (leak > 0.0) {
    vec2 d1 = uv - leakC.xy, d2 = uv - leakC.zw;
    float l1 = exp(-dot(d1, d1) / 0.09), l2 = exp(-dot(d2, d2) / 0.05);
    vec3 l = clamp(leak * (vec3(1.0, 0.55, 0.2) * 0.95 * l1 + vec3(1.0, 0.3, 0.45) * 0.7 * l2), 0.0, 1.0);
    c = 1.0 - (1.0 - c) * (1.0 - l);
  }
  if (sepia > 0.0) {
    vec3 sp = vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131)));
    c = mix(c, sp, sepia);
  }
  c += bright;
  if (vig > 0.0) {
    float d = length((uv - 0.5) * size) / length(size * 0.5);
    float k = cos(vig * d);
    c *= d > 1.0 ? 0.0 : k * k * k * k;
  }
  if (scan.y > 0.0 && fract(uv.y / scan.x) < 1.0 / (scan.x * size.y)) c *= 1.0 - scan.y;
  if (grain > 0.0) c += (rnd(floor(uv * size)) - 0.5) * 2.0 * grain;
  o = vec4(clamp(c, 0.0, 1.0), src.a);
}`;

/** 2×2×2 identity LUT for clips with effects but no grade. */
const IDENTITY: Lut = { size: 2, data: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]) };

type Uniforms = Record<string, WebGLUniformLocation | null>;
const NAMES = ['n', 'split', 'count', 'useMask', 'off0', 'off1', 'off2', 'off3', 'asp', 'size', 'shake', 'pixel', 'blur', 'sharp', 'shift', 'glow', 'glowSigma', 'leak', 'leakC', 'sepia', 'bright', 'vig', 'scan', 'grain', 'seed'];

/**
 * Draws a <video> or <img> through a 3D LUT and the clip's video effects with WebGL2, on top of
 * the element (which stays in the page, hidden, so playback and seeking work as before). Calls
 * onFail when the GPU path is not available; the caller then shows the plain element.
 */
/** One grade step for the preview: a LUT, and the power window it is limited to (picture of the clip's size). */
export interface GradeStep {
  lut: Lut;
  mask?: HTMLCanvasElement;
  /** Window offset now (tracking), fractions of the frame. */
  off?: [number, number];
}
export const MAX_STEPS = 4;

export function GradeCanvas({ source, lut, steps, fx = NO_FX, split = -1, maxSize = 1920, onFail }: {
  source: React.RefObject<HTMLVideoElement | HTMLImageElement | null>;
  lut?: Lut;
  /** Several grade steps (power windows); takes the place of `lut`. */
  steps?: GradeStep[];
  /** Effects for this frame (model/effects fxFrame). */
  fx?: FxFrame;
  /** 0..1: left of it shows the ungraded picture. -1 = off. */
  split?: number;
  /** Longest side drawn (Preview quality). */
  maxSize?: number;
  onFail: (why: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const gl = useRef<{ ctx: WebGL2RenderingContext; lutTex: WebGLTexture[]; maskTex: WebGLTexture[]; u: Uniforms; luts: (Lut | undefined)[]; masks: (HTMLCanvasElement | undefined)[] } | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const list = (steps ?? (lut ? [{ lut }] : [])).slice(0, MAX_STEPS);
  const now = useRef({ steps: list, fx, split, maxSize });
  now.current = { steps: list, fx, split, maxSize };

  // Set up WebGL once.
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!ctx) return failRef.current('WebGL2 nahi mila');
    const sh = (type: number, src: string) => {
      const s = ctx.createShader(type)!;
      ctx.shaderSource(s, src);
      ctx.compileShader(s);
      if (!ctx.getShaderParameter(s, ctx.COMPILE_STATUS)) throw new Error(ctx.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    try {
      const prog = ctx.createProgram()!;
      ctx.attachShader(prog, sh(ctx.VERTEX_SHADER, VS));
      ctx.attachShader(prog, sh(ctx.FRAGMENT_SHADER, FS));
      ctx.linkProgram(prog);
      if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) throw new Error(ctx.getProgramInfoLog(prog) ?? 'link');
      ctx.useProgram(prog);
      const buf = ctx.createBuffer();
      ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
      ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);
      const loc = ctx.getAttribLocation(prog, 'p');
      ctx.enableVertexAttribArray(loc);
      ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
      const img = ctx.createTexture()!;
      ctx.activeTexture(ctx.TEXTURE0);
      ctx.bindTexture(ctx.TEXTURE_2D, img);
      for (const [k, v] of [[ctx.TEXTURE_MIN_FILTER, ctx.LINEAR], [ctx.TEXTURE_MAG_FILTER, ctx.LINEAR], [ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE]])
        ctx.texParameteri(ctx.TEXTURE_2D, k, v);
      ctx.uniform1i(ctx.getUniformLocation(prog, 'img'), 0);
      ctx.pixelStorei(ctx.UNPACK_ALIGNMENT, 1);
      const lutTex: WebGLTexture[] = [];
      const maskTex: WebGLTexture[] = [];
      for (let i = 0; i < MAX_STEPS; i++) {
        // LUTs on units 1-4, window pictures on units 5-8 (each starts as a tiny placeholder).
        const t = ctx.createTexture()!;
        ctx.activeTexture(ctx.TEXTURE1 + i);
        ctx.bindTexture(ctx.TEXTURE_3D, t);
        for (const [k, v] of [[ctx.TEXTURE_MIN_FILTER, ctx.LINEAR], [ctx.TEXTURE_MAG_FILTER, ctx.LINEAR], [ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_R, ctx.CLAMP_TO_EDGE]])
          ctx.texParameteri(ctx.TEXTURE_3D, k, v);
        ctx.texImage3D(ctx.TEXTURE_3D, 0, ctx.RGB16F, IDENTITY.size, IDENTITY.size, IDENTITY.size, 0, ctx.RGB, ctx.FLOAT, IDENTITY.data);
        ctx.uniform1i(ctx.getUniformLocation(prog, `lut${i}`), 1 + i);
        lutTex.push(t);
        const m = ctx.createTexture()!;
        ctx.activeTexture(ctx.TEXTURE5 + i);
        ctx.bindTexture(ctx.TEXTURE_2D, m);
        for (const [k, v] of [[ctx.TEXTURE_MIN_FILTER, ctx.LINEAR], [ctx.TEXTURE_MAG_FILTER, ctx.LINEAR], [ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE]])
          ctx.texParameteri(ctx.TEXTURE_2D, k, v);
        ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, 1, 1, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
        ctx.uniform1i(ctx.getUniformLocation(prog, `mask${i}`), 5 + i);
        maskTex.push(m);
      }
      const u: Uniforms = {};
      for (const name of NAMES) u[name] = ctx.getUniformLocation(prog, name);
      gl.current = { ctx, lutTex, maskTex, u, luts: [], masks: [] };
    } catch (e) {
      failRef.current(String(e));
    }
    // The context goes with the canvas (losing it here would break React's dev double mount).
    return () => {
      gl.current = null;
    };
  }, []);

  const draw = () => {
    const g = gl.current;
    const el = source.current;
    const canvas = ref.current;
    if (!g || !el || !canvas) return;
    const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (!w || !h || (el instanceof HTMLVideoElement && el.readyState < 2)) return;
    const cur = now.current;
    const { ctx, u } = g;
    // Upload LUTs and window pictures only when they change.
    const sizes = [2, 2, 2, 2], has = [0, 0, 0, 0];
    const offs: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
    cur.steps.forEach((st, i) => {
      if (g.luts[i] !== st.lut) {
        g.luts[i] = st.lut;
        ctx.activeTexture(ctx.TEXTURE1 + i);
        ctx.bindTexture(ctx.TEXTURE_3D, g.lutTex[i]);
        ctx.pixelStorei(ctx.UNPACK_ALIGNMENT, 1);
        ctx.texImage3D(ctx.TEXTURE_3D, 0, ctx.RGB16F, st.lut.size, st.lut.size, st.lut.size, 0, ctx.RGB, ctx.FLOAT, st.lut.data);
      }
      sizes[i] = st.lut.size;
      if (st.mask) {
        if (g.masks[i] !== st.mask) {
          g.masks[i] = st.mask;
          ctx.activeTexture(ctx.TEXTURE5 + i);
          ctx.bindTexture(ctx.TEXTURE_2D, g.maskTex[i]);
          ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, st.mask);
        }
        has[i] = 1;
        offs[i] = st.off ?? [0, 0];
      }
    });
    ctx.uniform4f(u.n, ...(sizes as [number, number, number, number]));
    ctx.uniform4f(u.useMask, ...(has as [number, number, number, number]));
    offs.forEach((o, i) => ctx.uniform2f(u[`off${i}`], o[0], o[1]));
    ctx.uniform1f(u.count, cur.steps.length);
    // Enough pixels for the preview, not the full 4K.
    const k = Math.min(1, cur.maxSize / Math.max(w, h));
    const cw = Math.round(w * k), ch = Math.round(h * k);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const fx = cur.fx;
    ctx.uniform1f(u.split, cur.split);
    ctx.uniform2f(u.asp, h / w, 1);
    ctx.uniform2f(u.size, cw, ch);
    ctx.uniform3f(u.shake, ...fx.shake);
    ctx.uniform1f(u.pixel, fx.pixel);
    ctx.uniform1f(u.blur, fx.blur);
    ctx.uniform1f(u.sharp, fx.sharp);
    ctx.uniform3f(u.shift, ...fx.shift);
    ctx.uniform1f(u.glow, fx.glow);
    ctx.uniform1f(u.glowSigma, fx.glowSigma);
    ctx.uniform1f(u.leak, fx.leak);
    ctx.uniform4f(u.leakC, ...fx.leakC);
    ctx.uniform1f(u.sepia, fx.sepia);
    ctx.uniform1f(u.bright, fx.bright);
    ctx.uniform1f(u.vig, fx.vig);
    ctx.uniform2f(u.scan, ...fx.scan);
    ctx.uniform1f(u.grain, fx.grain);
    ctx.uniform1f(u.seed, (performance.now() % 1000) / 10);
    ctx.viewport(0, 0, cw, ch);
    ctx.activeTexture(ctx.TEXTURE0);
    try {
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, el);
    } catch (e) {
      // A video from another origin without CORS cannot be read.
      return failRef.current(String(e));
    }
    ctx.drawArrays(ctx.TRIANGLE_STRIP, 0, 4);
  };

  // New grade, effects or time: draw again.
  useEffect(() => draw());

  // Redraw on every new video frame (or image load).
  useEffect(() => {
    const el = source.current;
    if (!el) return;
    let stop = false;
    let raf = 0;
    if (el instanceof HTMLVideoElement && 'requestVideoFrameCallback' in el) {
      const onFrame = () => {
        if (stop) return;
        draw();
        el.requestVideoFrameCallback(onFrame);
      };
      el.requestVideoFrameCallback(onFrame);
      // Paused seeks also deliver a frame, but draw once now for the first paint.
      raf = requestAnimationFrame(draw);
      const again = () => draw();
      el.addEventListener('seeked', again);
      el.addEventListener('loadeddata', again);
      return () => {
        stop = true;
        cancelAnimationFrame(raf);
        el.removeEventListener('seeked', again);
        el.removeEventListener('loadeddata', again);
      };
    }
    const loop = () => {
      if (stop) return;
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    if (el instanceof HTMLImageElement) el.addEventListener('load', draw);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      if (el instanceof HTMLImageElement) el.removeEventListener('load', draw);
    };
  });

  return <canvas ref={ref} className="grade-canvas" />;
}
