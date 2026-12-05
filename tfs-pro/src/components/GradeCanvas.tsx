import { useEffect, useRef } from 'react';
import { Lut } from '../model/color';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D img; uniform sampler3D lut; uniform float n; uniform float split;
in vec2 uv; out vec4 o;
void main() {
  vec4 c = texture(img, uv);
  // Sample at texel centres so 0 and 1 hit the first and last LUT entries (like FFmpeg's lut3d).
  vec3 q = (clamp(c.rgb, 0.0, 1.0) * (n - 1.0) + 0.5) / n;
  // Before / after split: the left part shows the picture as shot.
  o = uv.x < split ? c : vec4(texture(lut, q).rgb, c.a);
}`;

/**
 * Draws a <video> or <img> through a 3D LUT with WebGL2, on top of the element (which stays
 * in the page, hidden, so playback and seeking work as before). Calls onFail when the GPU
 * path is not available; the caller then shows the plain element.
 */
export function GradeCanvas({ source, lut, split = -1, onFail }: {
  source: React.RefObject<HTMLVideoElement | HTMLImageElement | null>;
  lut: Lut;
  /** 0..1: left of it shows the ungraded picture. -1 = off. */
  split?: number;
  onFail: (why: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const gl = useRef<{ ctx: WebGL2RenderingContext; lutTex: WebGLTexture; nLoc: WebGLUniformLocation | null; splitLoc: WebGLUniformLocation | null } | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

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
      gl.current = { ctx, lutTex, nLoc: ctx.getUniformLocation(prog, 'n'), splitLoc: ctx.getUniformLocation(prog, 'split') };
    } catch (e) {
      failRef.current(String(e));
    }
    // The context goes with the canvas (losing it here would break React's dev double mount).
    return () => {
      gl.current = null;
    };
  }, []);

  // Upload the LUT when it changes.
  useEffect(() => {
    const g = gl.current;
    if (!g) return;
    const { ctx } = g;
    ctx.activeTexture(ctx.TEXTURE1);
    ctx.bindTexture(ctx.TEXTURE_3D, g.lutTex);
    ctx.pixelStorei(ctx.UNPACK_ALIGNMENT, 1);
    ctx.texImage3D(ctx.TEXTURE_3D, 0, ctx.RGB16F, lut.size, lut.size, lut.size, 0, ctx.RGB, ctx.FLOAT, lut.data);
    ctx.uniform1f(g.nLoc, lut.size);
    ctx.uniform1f(g.splitLoc, split);
    draw();
  });

  const draw = () => {
    const g = gl.current;
    const el = source.current;
    const canvas = ref.current;
    if (!g || !el || !canvas) return;
    const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (!w || !h || (el instanceof HTMLVideoElement && el.readyState < 2)) return;
    // Enough pixels for the preview, not the full 4K.
    const k = Math.min(1, 1920 / Math.max(w, h));
    const cw = Math.round(w * k), ch = Math.round(h * k);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const { ctx } = g;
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
