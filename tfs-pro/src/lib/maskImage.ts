// Draws a clip's mask as a grey picture (white = shown). The preview uses it as a CSS mask and
// the export uses the same drawing as a PNG with FFmpeg's alphamerge, so both cut the same.
import { Mask, MaskShape } from '../model/types';

export const MASK_SHAPES: { id: MaskShape; name: string }[] = [
  { id: 'linear', name: 'Line' },
  { id: 'mirror', name: 'Mirror' },
  { id: 'circle', name: 'Circle' },
  { id: 'rect', name: 'Rectangle' },
  { id: 'heart', name: 'Heart' },
  { id: 'star', name: 'Star' },
];

export function defaultMask(shape: MaskShape): Mask {
  const box = shape === 'linear' || shape === 'mirror' ? { w: 1, h: 0.3 } : shape === 'rect' ? { w: 0.6, h: 0.4 } : { w: 0.6, h: 0.6 * (9 / 16) };
  return { shape, x: 0, y: 0, ...box, rotation: 0, feather: 0, round: 0, invert: false };
}

/**
 * Draw the mask on a canvas of the clip's size: `gray` (white shows, black hides; FFmpeg's
 * alphamerge) or `alpha` (opaque shows, transparent hides; CSS mask-image).
 */
export function drawMask(m: Mask, W: number, H: number, mode: 'gray' | 'alpha' = 'gray', canvas: HTMLCanvasElement = document.createElement('canvas')) {
  canvas.width = Math.max(1, Math.round(W));
  canvas.height = Math.max(1, Math.round(H));
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  let fg = '#fff';
  if (mode === 'gray') {
    ctx.fillStyle = m.invert ? '#fff' : '#000';
    ctx.fillRect(0, 0, W, H);
    if (m.invert) fg = '#000';
  } else if (m.invert) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'destination-out';
  }
  const blur = m.feather * 0.12 * Math.min(W, H);
  if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(2)}px)`;
  ctx.fillStyle = fg;
  ctx.translate(W / 2 + m.x * W, H / 2 + m.y * H);
  ctx.rotate((m.rotation * Math.PI) / 180);
  const w = m.w * W;
  const h = m.h * H;
  const big = 4 * Math.max(W, H);
  ctx.beginPath();
  switch (m.shape) {
    case 'linear':
      // Everything above the line shows.
      ctx.rect(-big, -big, 2 * big, big);
      break;
    case 'mirror':
      ctx.rect(-big, -h / 2, 2 * big, h);
      break;
    case 'circle':
      ctx.ellipse(0, 0, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
      break;
    case 'rect': {
      const r = (m.round * Math.min(w, h)) / 2;
      ctx.roundRect(-w / 2, -h / 2, w, h, r);
      break;
    }
    case 'heart': {
      // A heart in a w × h box.
      const X = (u: number) => (u - 0.5) * w;
      const Y = (v: number) => (v - 0.5) * h;
      ctx.moveTo(X(0.5), Y(0.98));
      ctx.bezierCurveTo(X(0.1), Y(0.7), X(-0.05), Y(0.38), X(0.05), Y(0.2));
      ctx.bezierCurveTo(X(0.15), Y(0.0), X(0.42), Y(0.0), X(0.5), Y(0.22));
      ctx.bezierCurveTo(X(0.58), Y(0.0), X(0.85), Y(0.0), X(0.95), Y(0.2));
      ctx.bezierCurveTo(X(1.05), Y(0.38), X(0.9), Y(0.7), X(0.5), Y(0.98));
      break;
    }
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.38 : 1;
        const px = Math.cos(a) * r * (w / 2);
        const py = Math.sin(a) * r * (h / 2);
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
  }
  ctx.fill();
  return canvas;
}

const cache = new Map<string, string>();

/** The mask as a PNG data URL (cached; preview sizes are small). */
export function maskDataUrl(m: Mask, W: number, H: number, mode: 'gray' | 'alpha' = 'alpha'): string {
  const key = JSON.stringify([m, Math.round(W), Math.round(H), mode]);
  let url = cache.get(key);
  if (!url) {
    url = drawMask(m, W, H, mode).toDataURL('image/png');
    if (cache.size > 60) cache.clear();
    cache.set(key, url);
  }
  return url;
}

/** Base64 PNG (no data: prefix) for the export. */
export const maskPng = (m: Mask, W: number, H: number) => maskDataUrl(m, W, H, 'gray').split(',')[1];

/** Text metrics from the webview's own fonts (the same fonts the preview draws with), for karaoke words in the export. */
let measureCtx: CanvasRenderingContext2D | null = null;
export function canvasMeasure(text: string, font: string, bold: boolean, px: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  ctx.font = `${bold ? 700 : 400} ${px}px "${font.replace(/"/g, '')}", "Baloo 2", "Nirmala UI", sans-serif`;
  const m = ctx.measureText(text);
  return { w: m.width, ascent: m.fontBoundingBoxAscent ?? px * 0.8, descent: m.fontBoundingBoxDescent ?? px * 0.22 };
}
