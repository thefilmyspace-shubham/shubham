// Colour pixels for the Color page: frames of a clip (Color Match, auto white balance), the frame on
// screen (scopes, picker) and a reference picture the user picks.

const canvas = () => {
  const c = document.createElement('canvas');
  return { c, ctx: c.getContext('2d', { willReadFrequently: true })! };
};

/** Small RGBA copy of what a <video> or <img> shows now (longest side `max`). Null if not ready. */
export function elementPixels(el: HTMLVideoElement | HTMLImageElement, max = 256): ImageData | null {
  const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!w || !h || (el instanceof HTMLVideoElement && el.readyState < 2)) return null;
  const k = Math.min(1, max / Math.max(w, h));
  const { c, ctx } = canvas();
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  try {
    ctx.drawImage(el, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height);
  } catch {
    return null;
  }
}

/** Average colour (0..1) of a few pixels around a point (fx, fy are 0..1 of the picture). */
export function pixelAt(el: HTMLVideoElement | HTMLImageElement, fx: number, fy: number): [number, number, number] | null {
  const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!w || !h) return null;
  const { c, ctx } = canvas();
  c.width = 5;
  c.height = 5;
  try {
    ctx.drawImage(el, Math.max(0, fx * w - 2), Math.max(0, fy * h - 2), 5, 5, 0, 0, 5, 5);
    const d = ctx.getImageData(0, 0, 5, 5).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    return sum.map((v) => v / 25 / 255) as [number, number, number];
  } catch {
    return null;
  }
}

/** The <video> or <img> of a clip in the preview. */
export const clipElement = (clipId: string) =>
  document.querySelector<HTMLVideoElement | HTMLImageElement>(`.preview [data-clip="${CSS.escape(clipId)}"] video, .preview [data-clip="${CSS.escape(clipId)}"] img`);

/** Pixels of a few frames of a video (or a picture), all in one buffer for statistics. */
export async function framePixels(url: string, kind: 'video' | 'image', times: number[], max = 160): Promise<Uint8ClampedArray> {
  if (kind === 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    return elementPixels(img, max)?.data ?? new Uint8ClampedArray();
  }
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.preload = 'auto';
  v.src = url;
  await new Promise<void>((resolve, reject) => {
    v.onloadeddata = () => resolve();
    v.onerror = () => reject(new Error('Video khul nahi paya'));
  });
  const parts: Uint8ClampedArray[] = [];
  try {
    for (const t of times) {
      await new Promise<void>((resolve) => {
        const done = () => {
          v.removeEventListener('seeked', done);
          resolve();
        };
        v.addEventListener('seeked', done);
        v.currentTime = Math.max(0, Math.min((v.duration || t) - 0.05, t));
      });
      const px = elementPixels(v, max);
      if (px) parts.push(px.data);
    }
  } finally {
    v.removeAttribute('src');
    v.load();
  }
  const out = new Uint8ClampedArray(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Let the user pick a picture; its pixels and a small preview. */
export function pickReferenceImage(): Promise<{ name: string; px: Uint8ClampedArray; thumb: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        const url = URL.createObjectURL(f);
        const img = new Image();
        img.src = url;
        await img.decode();
        const px = elementPixels(img, 200);
        const small = elementPixels(img, 120);
        URL.revokeObjectURL(url);
        if (!px || !small) return reject(new Error('Ye picture padhi nahi ja saki'));
        const { c, ctx } = canvas();
        c.width = small.width;
        c.height = small.height;
        ctx.putImageData(small, 0, 0);
        resolve({ name: f.name, px: px.data, thumb: c.toDataURL('image/jpeg', 0.8) });
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
