import { useEffect, useRef, useState } from 'react';
import { useStore, viewTime } from '../../store';
import { bakeGrade, hueColor, hueDir, isGraded, sampleLut, toYcc } from '../../model/color';
import { Clip } from '../../model/types';
import { useLut } from '../../lib/luts';
import { clipElement, elementPixels } from '../../lib/frames';

type Scope = 'wave' | 'parade' | 'vec' | 'hist';
const SCOPES: [Scope, string][] = [['wave', 'Waveform'], ['parade', 'Parade'], ['vec', 'Vectorscope'], ['hist', 'Histogram']];
const SW = 320, SH = 170;

/** The selected clip's frame on screen, after its grade, as RGB 0..1 per pixel. */
function graded(px: ImageData, lut: ReturnType<typeof bakeGrade> | undefined): Float32Array {
  const out = new Float32Array(px.width * px.height * 3);
  const d = px.data;
  for (let i = 0, o = 0; i < d.length; i += 4, o += 3) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    if (lut) {
      const v = sampleLut(lut, r, g, b);
      out[o] = v[0];
      out[o + 1] = v[1];
      out[o + 2] = v[2];
    } else {
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
    }
  }
  return out;
}

function draw(ctx: CanvasRenderingContext2D, scope: Scope, rgb: Float32Array, w: number, h: number) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#0d0f13';
  ctx.fillRect(0, 0, SW, SH);
  const img = ctx.createImageData(SW, SH);
  const acc = new Float32Array(SW * SH * 3);
  const put = (x: number, y: number, c: number, v: number) => {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= SW || yi >= SH) return;
    acc[(yi * SW + xi) * 3 + c] += v;
  };
  const gain = (SW * SH) / (w * h) / 6;
  if (scope === 'wave' || scope === 'parade') {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 3;
        if (scope === 'wave') {
          const y = 0.2126 * rgb[o] + 0.7152 * rgb[o + 1] + 0.0722 * rgb[o + 2];
          const x = (i / w) * SW, yy = (1 - y) * (SH - 1);
          put(x, yy, 0, gain); put(x, yy, 1, gain); put(x, yy, 2, gain);
        } else
          for (let c = 0; c < 3; c++) put(((c + i / w) / 3) * SW, (1 - rgb[o + c]) * (SH - 1), c, gain * 2);
      }
  } else if (scope === 'vec') {
    const cx = SW / 2, cy = SH / 2, R = SH / 2 - 6;
    for (let o = 0; o < rgb.length; o += 3) {
      const [, cb, cr] = toYcc(rgb[o], rgb[o + 1], rgb[o + 2]);
      const x = cx + (cb / 0.6) * R, y = cy - (cr / 0.6) * R;
      put(x, y, 0, gain * 3); put(x, y, 1, gain * 3); put(x, y, 2, gain * 3);
    }
  }
  if (scope !== 'hist') {
    for (let i = 0; i < SW * SH; i++) {
      const tint = scope === 'wave' || scope === 'vec' ? [0.55, 1, 0.65] : [1, 1, 1];
      for (let c = 0; c < 3; c++) {
        const v = scope === 'parade' ? acc[i * 3 + c] : acc[i * 3] * tint[c];
        img.data[i * 4 + c] = Math.min(255, 13 + Math.sqrt(v) * 200);
      }
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  // Guides.
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '9px sans-serif';
  if (scope === 'wave' || scope === 'parade') {
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      const y = (1 - v) * (SH - 1) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(SW, y); ctx.stroke();
      ctx.fillText(String(Math.round(v * 1023)), 2, Math.max(9, y - 2));
    }
  } else if (scope === 'vec') {
    const cx = SW / 2, cy = SH / 2, R = SH / 2 - 6;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
    // Skin tone line and the 75% colour targets.
    const [sx, sy] = hueDir(0.1);
    ctx.strokeStyle = 'rgba(240,200,90,0.5)';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + sx * R, cy - sy * R); ctx.stroke();
    for (const [name, c] of [['R', [0.75, 0, 0]], ['Y', [0.75, 0.75, 0]], ['G', [0, 0.75, 0]], ['C', [0, 0.75, 0.75]], ['B', [0, 0, 0.75]], ['M', [0.75, 0, 0.75]]] as [string, number[]][]) {
      const [, cb, cr] = toYcc(c[0], c[1], c[2]);
      const x = cx + (cb / 0.6) * R, y = cy - (cr / 0.6) * R;
      ctx.strokeStyle = `rgba(${c.map((v) => Math.round(v * 340)).join(',')},0.8)`;
      ctx.strokeRect(x - 4, y - 4, 8, 8);
      ctx.fillText(name, x + 6, y + 3);
    }
  } else {
    const bins = [new Float32Array(256), new Float32Array(256), new Float32Array(256)];
    for (let o = 0; o < rgb.length; o += 3) for (let c = 0; c < 3; c++) bins[c][Math.min(255, Math.max(0, Math.round(rgb[o + c] * 255)))]++;
    const max = Math.max(1, ...bins.flatMap((b) => Array.from(b).slice(1, 255)));
    ctx.globalCompositeOperation = 'lighter';
    ['rgba(255,80,80,0.6)', 'rgba(80,210,120,0.6)', 'rgba(90,150,255,0.6)'].forEach((col, c) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, SH);
      for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * SW, SH - Math.min(1, bins[c][i] / max) * (SH - 4));
      ctx.lineTo(SW, SH);
      ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Waveform, RGB parade, vectorscope and histogram of the selected clip, after its grade. */
export function Scopes({ clip }: { clip?: Clip }) {
  const [scope, setScope] = useState<Scope>('wave');
  const ref = useRef<HTMLCanvasElement>(null);
  const playhead = useStore(viewTime);
  const playing = useStore((s) => s.playing);
  const bypass = useStore((s) => s.gradeBypass);
  const user = useLut(clip?.color?.lut?.path).lut;
  const [empty, setEmpty] = useState(false);
  const lut = clip?.color && !bypass && isGraded(clip.color) ? bakeGrade(clip.color, user) : undefined;
  const last = useRef(0);

  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const paint = () => {
      const el = clip && clipElement(clip.id);
      const px = el && elementPixels(el, 200);
      setEmpty(!px);
      if (!px) {
        ctx.fillStyle = '#0d0f13';
        ctx.fillRect(0, 0, SW, SH);
        return;
      }
      draw(ctx, scope, graded(px, lut), px.width, px.height);
    };
    // While playing, a few times a second is enough; paused: right away (after the frame is shown).
    const wait = playing ? Math.max(0, 200 - (performance.now() - last.current)) : 60;
    const t = setTimeout(() => {
      raf = requestAnimationFrame(() => {
        last.current = performance.now();
        paint();
      });
    }, wait);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, [clip, scope, lut, playhead, playing]);

  return (
    <div className="scopes">
      <div className="seg" role="group" aria-label="Scope">
        {SCOPES.map(([id, label]) => <button key={id} aria-pressed={scope === id} onClick={() => setScope(id)}>{label}</button>)}
      </div>
      <canvas ref={ref} width={SW} height={SH} className="scope-canvas" aria-label={SCOPES.find((s) => s[0] === scope)![1]} />
      {empty && <div className="hint dim">{clip ? 'Playhead ko is clip pe rakho' : 'Clip select karo'}</div>}
      <div className="hint dim" style={{ fontSize: 11 }}>
        {scope === 'vec' ? <>Peeli line = skin tone. Chehre ka rang isi line ke paas hona chahiye. <span className="hue-swatch" style={{ background: `rgb(${hueColor(0.1).map((v) => Math.round(v * 255)).join(',')})` }} /></> : scope === 'hist' ? 'Left = kaala, right = safed. Kinaaron pe deewar = clipping.' : '0 = kaala, 1023 = safed. Upar ya neeche chipka = detail gayi.'}
      </div>
    </div>
  );
}
