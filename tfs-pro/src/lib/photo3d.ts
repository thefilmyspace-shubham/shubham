// 3D Photo in the app: depth from the model (on this computer), the live WebGL view, and the render
// to a video clip that replaces the photo on the timeline (so preview and export need nothing new).
import { commit, getState, toast } from '../store';
import type { Clip, MediaItem, Project } from '../model/types';
import { apply3d, cleanDepth, focusOf, frameCount, modelSize, renderSize, type Photo3D } from '../model/photo3d';
import { camAt, camOverscan, presetCamera, viewOf, type Camera3D } from '../model/camera3d';
export { remove3d } from '../model/photo3d';
import { isDesktop } from './platform';

// ---- Depth ----------------------------------------------------------------------------------

export interface DepthMap { near: Float32Array; w: number; h: number }

type Ort = typeof import('onnxruntime-web/webgpu');
let ortP: Promise<Ort> | null = null;
let sessionP: Promise<import('onnxruntime-web/webgpu').InferenceSession> | null = null;
const depthCache = new Map<string, DepthMap>();

/** The model's bytes: the desktop app downloads it once (checked against its SHA-256); the browser preview uses /models if it is there. */
async function modelBytes(onProgress?: (pct: number) => void): Promise<ArrayBuffer> {
  if (isDesktop) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');
    const off = await listen<{ pct: number }>('depth-progress', (e) => onProgress?.(e.payload.pct));
    try {
      return await invoke<ArrayBuffer>('depth_model_bytes');
    } finally {
      off();
    }
  }
  const r = await fetch('/models/depth-anything-v2-small-fp16.onnx');
  if (!r.ok) throw new Error('3D model nahi mila (desktop app mein pehli baar download hota hai)');
  return r.arrayBuffer();
}

async function session(onProgress?: (pct: number) => void) {
  ortP ??= import('onnxruntime-web/webgpu');
  const ort = await ortP;
  sessionP ??= (async () => {
    const bytes = await modelBytes(onProgress);
    const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    try {
      return await ort.InferenceSession.create(bytes, { executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'] });
    } catch {
      return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    }
  })();
  try {
    return await sessionP;
  } catch (e) {
    sessionP = null;
    throw e;
  }
}

/** How near each part of the picture is (0 far … 1 near), at the model's size. Kept per photo. */
export async function depthOf(key: string, img: HTMLImageElement | ImageBitmap, onProgress?: (pct: number) => void): Promise<DepthMap> {
  const hit = depthCache.get(key);
  if (hit) return hit;
  const s = await session(onProgress);
  const ort = await ortP!;
  const { w, h } = modelSize(img.width, img.height);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const input = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) input[c * w * h + i] = (px[i * 4 + c] / 255 - mean[c]) / std[c];
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) });
  const t = out[s.outputNames[0]];
  const dims = t.dims;
  const oh = dims[dims.length - 2];
  const ow = dims[dims.length - 1];
  const raw = (await t.getData()) as Float32Array;
  const map = { near: cleanDepth(raw, ow, oh), w: ow, h: oh };
  depthCache.set(key, map);
  return map;
}

// ---- Drawing --------------------------------------------------------------------------------

const VS = `#version 300 es
in vec2 a_uv;
uniform sampler2D u_depth;
uniform vec3 u_pos;
uniform mat3 u_rot;
uniform float u_m, u_range, u_aspect;
out vec2 v_uv;
void main() {
  float near = textureLod(u_depth, a_uv, 0.0).r;
  float d = 1.0 + (1.0 - near) * u_range;
  vec2 uv = vec2(a_uv.x * 2.0 - 1.0, 1.0 - a_uv.y * 2.0);
  vec3 q = vec3(uv.x * u_aspect * d, uv.y * d, d) - u_pos;
  vec3 c = q * u_rot;
  float z = max(c.z, 0.01);
  gl_Position = vec4(u_m * c.x / (z * u_aspect), u_m * c.y / z, clamp((z - 2.0) / 3.0, -1.0, 1.0), 1.0);
  v_uv = a_uv;
}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D u_img;
in vec2 v_uv;
out vec4 o;
void main() { o = vec4(texture(u_img, v_uv).rgb, 1.0); }`;

/** The photo on a depth mesh, drawn from a moving camera. */
export class Scene3D {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private count = 0;
  private img: WebGLTexture;
  private depth: WebGLTexture;
  private near: Float32Array = new Float32Array([0.5]);

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('Is computer pe WebGL2 nahi chala');
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    this.prog = gl.createProgram()!;
    gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(this.prog);
    if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.prog) ?? 'program');
    this.vao = gl.createVertexArray()!;
    this.img = gl.createTexture()!;
    this.depth = gl.createTexture()!;
  }

  /** Photo and its depth map. The mesh follows the photo's shape (about 1 vertex per 4 – 6 px of the depth map). */
  setPhoto(img: TexImageSource, d: DepthMap) {
    const gl = this.gl;
    this.near = d.near;
    gl.bindTexture(gl.TEXTURE_2D, this.img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const bytes = new Uint8Array(d.w * d.h);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(d.near[i] * 255);
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, d.w, d.h, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Grid mesh.
    const cols = Math.min(320, Math.max(64, d.w));
    const rows = Math.min(320, Math.max(64, Math.round((cols * d.h) / d.w)));
    const uv = new Float32Array((cols + 1) * (rows + 1) * 2);
    for (let y = 0, i = 0; y <= rows; y++) for (let x = 0; x <= cols; x++, i += 2) { uv[i] = x / cols; uv[i + 1] = y / rows; }
    const idx = new Uint32Array(cols * rows * 6);
    for (let y = 0, i = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, i += 6) {
        const a = y * (cols + 1) + x;
        const b = a + cols + 1;
        idx.set([a, b, a + 1, a + 1, b, b + 1], i);
      }
    }
    this.count = idx.length;
    gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'a_uv');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  /** How far the subject is (the plane the camera looks at). */
  focus(range: number) {
    return focusOf(this.near, range);
  }

  /** Draw the frame at time t (seconds) of a clip `seconds` long, through the camera. */
  draw(cam: Camera3D, range: number, t: number, seconds: number) {
    const gl = this.gl;
    const focus = this.focus(range);
    const aspect = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
    const zoom = camOverscan(cam, seconds, range, focus, aspect);
    const view = viewOf(camAt(cam, t), focus, cam.poi);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.img);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'u_img'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'u_depth'), 1);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'u_pos'), ...view.pos);
    // Columns right, up, forward: q * M = (q·right, q·up, q·forward).
    gl.uniformMatrix3fv(gl.getUniformLocation(this.prog, 'u_rot'), false, [...view.right, ...view.up, ...view.fwd]);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_m'), view.m * zoom);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_range'), range);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_aspect'), aspect);
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }
}

// ---- Photo loading -------------------------------------------------------------------------

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, bad) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => ok(im);
    im.onerror = () => bad(new Error('Photo nahi khuli'));
    im.src = url;
  });
}

/** The photo a 3D clip comes from (the clip's own media, or the photo it was made from). */
export function sourcePhoto(p: Project, clip: Clip): MediaItem | undefined {
  const id = clip.photo3d?.source ?? clip.mediaId;
  const m = p.media.find((x) => x.id === id);
  return m?.kind === 'image' ? m : undefined;
}

// ---- Making the clip -------------------------------------------------------------------------

/** Short name for a camera setup (file names). */
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};

let cancelled = false;
export const cancelRender = () => {
  cancelled = true;
};

const toB64 = (blob: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => bad(r.error);
    r.readAsDataURL(blob);
  });

/**
 * Render the move to a video and put it on the timeline in place of the photo (same place, length,
 * size, colour and keyframes). The photo stays in Media; "Wapas photo" brings it back.
 */
export async function make3dClip(clipId: string, settings: Omit<Photo3D, 'source'>, onStep: (text: string, pct: number) => void): Promise<void> {
  if (!isDesktop) throw new Error('3D clip banana desktop app mein hota hai (browser preview mein sirf dekh sakte ho)');
  const p0 = getState().project;
  const clip = p0.clips.find((c) => c.id === clipId);
  const photo = clip && sourcePhoto(p0, clip);
  if (!clip || !photo) throw new Error('Pehle timeline pe ek photo select karo');
  const { invoke, convertFileSrc } = await import('@tauri-apps/api/core');
  onStep('Photo padh rahe hain', 0);
  const img = await loadImage(photo.url || convertFileSrc(photo.path));
  const depth = await depthOf(photo.path || photo.id, img, (pct) => onStep(`3D model download (ek baar): ${pct}%`, pct));
  const size = renderSize(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const scene = new Scene3D(canvas);
  scene.setPhoto(img, depth);
  const seconds = (clip.out - clip.in) / (clip.speed || 1);
  const fps = p0.fps || 30;
  const frames = frameCount(seconds, fps);
  const cam = presetCamera(settings.move, settings.amount, seconds, scene.focus(settings.depth));
  const tag = `cam${hash(JSON.stringify(cam))}-${settings.depth.toFixed(2)}-${seconds.toFixed(2)}-${fps}`;
  const dir = await invoke<string>('photo3d_start', { path: photo.path, tag });
  cancelled = false;
  try {
    for (let i = 0; i < frames; i++) {
      if (cancelled) throw new Error('Cancel');
      scene.draw(cam, settings.depth, (seconds * i) / (frames - 1), seconds);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.95));
      if (!blob) throw new Error('Frame nahi bana');
      await invoke('photo3d_frame', { dir, index: i, jpg: await toB64(blob) });
      onStep(`3D frames: ${i + 1} / ${frames}`, ((i + 1) / frames) * 95);
    }
  } catch (e) {
    await invoke('photo3d_cancel', { dir }).catch(() => undefined);
    throw e;
  }
  onStep('Video bana rahe hain', 96);
  const stem = (photo.name.replace(/\.[^.]+$/, '') || 'Photo').slice(0, 60);
  const out = await invoke<string>('photo3d_finish', { dir, fps, name: `${stem} 3D ${tag}` });
  const { importPaths } = await import('./platform');
  const [video] = await importPaths([out]);
  if (!video) throw new Error('3D video import nahi hui');
  commit((p) => apply3d(p, clipId, { ...video, bin: photo.bin, needsProxy: false }, { move: settings.move, amount: settings.amount, depth: settings.depth, source: photo.id }));
  onStep('Ho gaya', 100);
  toast('3D clip lag gaya. Photo Media mein hai; Properties › 3D › "Wapas photo" se wapas.');
}
