import { useEffect, useRef } from 'react';
import { Lut } from '../model/color';
import { FxFrame, NO_FX } from '../model/effects';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D img; uniform sampler3D lut; uniform float n; uniform float split; uniform float useLut;
// Effects (see model/effects.ts): sizes are fractions of the clip's height (asp.x turns them into width units).
uniform vec2 asp; uniform vec2 size; uniform vec3 shake; uniform float pixel; uniform float blur; uniform float sharp;
uniform vec3 shift; uniform float glow; uniform float glowSigma; uniform float leak; uniform vec4 leakC;
uniform float sepia; uniform float bright; uniform float vig; uniform vec2 scan; uniform float grain; uniform float seed;
in vec2 uv; out vec4 o;
vec3 graded(vec2 p) {
  vec3 c = texture(img, p).rgb;
  if (useLut < 0.5) return c;
  // Sample at texel centres so 0 and 1 hit the first and last LUT entries (like FFmpeg's lut3d).
  return texture(lut, (clamp(c, 0.0, 1.0) * (n - 1.0) + 0.5) / n).rgb;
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
const NAMES = ['n', 'split', 'useLut', 'asp', 'size', 'shake', 'pixel', 'blur', 'sharp', 'shift', 'glow', 'glowSigma', 'leak', 'leakC', 'sepia', 'bright', 'vig', 'scan', 'grain', 'seed'];

/**
 * Draws a <video> or <img> through a 3D LUT and the clip's video effects with WebGL2, on top of
 * the element (which stays in the page, hidden, so playback and seeking work as before). Calls
 * onFail when the GPU path is not available; the caller then shows the plain element.
 */
export function GradeCanvas({ source, lut, fx = NO_FX, split = -1, maxSize = 1920, onFail }: {
  source: React.RefObject<HTMLVideoElement | HTMLImageElement | null>;
  lut?: Lut;
  /** Effects for this frame (model/effects fxFrame). */
  fx?: FxFrame;
  /** 0..1: left of it shows the ungraded picture. -1 = off. */
  split?: number;
  /** Longest side drawn (Preview quality). */
  maxSize?: number;
  onFail: (why: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const gl = useRef<{ ctx: WebGL2RenderingContext; lutTex: WebGLTexture; u: Uniforms; lut?: Lut } | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const now = useRef({ lut: lut ?? IDENTITY, useLut: !!lut, fx, split, maxSize });
  now.current = { lut: lut ?? IDENTITY, useLut: !!lut, fx, split, maxSize };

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
      const lutTex = ctx.createTexture()!;
      ctx.activeTexture(ctx.TEXTURE1);
      ctx.bindTexture(ctx.TEXTURE_3D, lutTex);
      for (const [k, v] of [[ctx.TEXTURE_MIN_FILTER, ctx.LINEAR], [ctx.TEXTURE_MAG_FILTER, ctx.LINEAR], [ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE], [ctx.TEXTURE_WRAP_R, ctx.CLAMP_TO_EDGE]])
        ctx.texParameteri(ctx.TEXTURE_3D, k, v);
      ctx.uniform1i(ctx.getUniformLocation(prog, 'img'), 0);
      ctx.uniform1i(ctx.getUniformLocation(prog, 'lut'), 1);
      const u: Uniforms = {};
      for (const name of NAMES) u[name] = ctx.getUniformLocation(prog, name);
      gl.current = { ctx, lutTex, u };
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
    // Upload the LUT only when it changes.
    if (g.lut !== cur.lut) {
      g.lut = cur.lut;
      ctx.activeTexture(ctx.TEXTURE1);
      ctx.bindTexture(ctx.TEXTURE_3D, g.lutTex);
      ctx.pixelStorei(ctx.UNPACK_ALIGNMENT, 1);
      ctx.texImage3D(ctx.TEXTURE_3D, 0, ctx.RGB16F, cur.lut.size, cur.lut.size, cur.lut.size, 0, ctx.RGB, ctx.FLOAT, cur.lut.data);
      ctx.uniform1f(u.n, cur.lut.size);
    }
    // Enough pixels for the preview, not the full 4K.
    const k = Math.min(1, cur.maxSize / Math.max(w, h));
    const cw = Math.round(w * k), ch = Math.round(h * k);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const fx = cur.fx;
    ctx.uniform1f(u.split, cur.split);
    ctx.uniform1f(u.useLut, cur.useLut ? 1 : 0);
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
