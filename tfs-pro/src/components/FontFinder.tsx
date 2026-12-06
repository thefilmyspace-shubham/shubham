// Font Finder: crop the text in a picture, type what it says, and the fonts on this computer that
// draw it most alike come first. Shape comparison only (model/fontmatch): no AI, no internet.
import { useEffect, useRef, useState } from 'react';
import { APP_FONTS } from '../model/fonts';
import { Ink, inkOf, inkScore, luminance } from '../model/fontmatch';
import { fontFamilies } from '../lib/platform';

interface Hit {
  family: string;
  bold: boolean;
  score: number;
}

const SIZE = 96;

/** The ink of `text` drawn in a font (null if it drew nothing). */
function drawInk(text: string, css: string): Ink | null {
  const c = document.createElement('canvas');
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.font = css;
  const w = Math.min(4000, Math.ceil(x.measureText(text).width) + 40);
  c.width = Math.max(40, w);
  c.height = Math.round(SIZE * 1.8);
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.font = css;
  x.fillStyle = '#000';
  x.textBaseline = 'middle';
  x.fillText(text, 20, c.height / 2);
  return inkOf(luminance(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height), c.width, c.height);
}

const sameInk = (a: Ink | null, b: Ink | null) => !!a && !!b && a.w === b.w && a.h === b.h && a.mask.every((v, i) => v === b.mask[i]);

export function FontFinder({ initialText, onPick, onClose }: { initialText: string; onPick: (family: string, bold: boolean) => void; onClose: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [text, setText] = useState(initialText.split('\n')[0].slice(0, 40));
  const [sel, setSel] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState<string>('');
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  const load = (file: Blob | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const im = new Image();
    im.onload = () => { setImg(im); setSel(null); setHits(null); };
    im.src = URL.createObjectURL(file);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => load([...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile());
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  // The picture, scaled to the dialog, with the crop box.
  useEffect(() => {
    const c = view.current;
    if (!c || !img) return;
    const k = Math.min(1, 640 / img.naturalWidth, 320 / img.naturalHeight);
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0, c.width, c.height);
    if (sel) {
      x.strokeStyle = '#ff3b5c';
      x.lineWidth = 2;
      x.strokeRect(sel.x * c.width, sel.y * c.height, sel.w * c.width, sel.h * c.height);
    }
  }, [img, sel]);

  const at = (e: React.MouseEvent) => {
    const r = view.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const find = async () => {
    if (!img || !text.trim()) return;
    // The cropped text at up to 800 px wide.
    const s = sel && sel.w > 0.01 && sel.h > 0.01 ? sel : { x: 0, y: 0, w: 1, h: 1 };
    const sw = s.w * img.naturalWidth, sh = s.h * img.naturalHeight;
    const k = Math.min(1, 800 / sw);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k));
    c.height = Math.max(1, Math.round(sh * k));
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, s.x * img.naturalWidth, s.y * img.naturalHeight, sw, sh, 0, 0, c.width, c.height);
    const target = inkOf(luminance(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height), c.width, c.height);
    if (!target) return setBusy('Is hisse mein text nahi dikha: box text ke around banao.');
    setBusy('Fonts load ho rahe hain…');
    await Promise.all(APP_FONTS.flatMap((f) => [document.fonts.load(`400 ${SIZE}px "${f.family}"`), document.fonts.load(`800 ${SIZE}px "${f.family}"`)])).catch(() => undefined);
    const system = await fontFamilies().catch(() => [] as string[]);
    const families = [...new Set([...APP_FONTS.map((f) => f.family), ...system])];
    const t = text.trim();
    const out: Hit[] = [];
    for (let i = 0; i < families.length; i++) {
      const fam = families[i].replace(/"/g, '');
      for (const bold of [false, true]) {
        const w = bold ? 800 : 400;
        const a = drawInk(t, `${w} ${SIZE}px "${fam}", monospace`);
        // A font this webview cannot draw falls back to another one: drawn twice with two different
        // fallbacks, the two only match when the font itself was used.
        if (!sameInk(a, drawInk(t, `${w} ${SIZE}px "${fam}", serif`)) || !a) continue;
        out.push({ family: fam, bold, score: inkScore(target, a) });
      }
      if (i % 20 === 19) {
        setBusy(`${i + 1} / ${families.length} fonts dekhe…`);
        await new Promise((r) => setTimeout(r));
      }
    }
    // Bold and regular of the same font often look alike: keep the better one.
    const best = new Map<string, Hit>();
    for (const h of out) if (!best.has(h.family) || best.get(h.family)!.score < h.score) best.set(h.family, h);
    setHits([...best.values()].sort((p, q) => q.score - p.score).slice(0, 8));
    setBusy('');
  };

  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Font Finder" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
        <div className="field-row"><h2 style={{ margin: 0 }}>Font Finder</h2><button className="btn small" onClick={onClose}>Band karo</button></div>
        <p className="hint" style={{ margin: 0 }}>
          Screenshot / photo daalo (ya Ctrl+V), text ke around box kheencho, aur jo likha hai wo type karo. Is computer ke fonts mein se sabse milte-julte pehle aayenge.
        </p>
        <div className="inline">
          <label className="btn small">Photo chuno<input type="file" accept="image/*" hidden onChange={(e) => load(e.target.files?.[0])} /></label>
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Photo mein kya likha hai (jaise SALE 50%)" aria-label="Text in the picture" style={{ flex: 1 }} />
        </div>
        {img && (
          <canvas
            ref={view}
            className="ff-view"
            aria-label="Picture: drag a box around the text"
            onMouseDown={(e) => { drag.current = at(e); setSel(null); }}
            onMouseMove={(e) => {
              if (!drag.current) return;
              const p = at(e), q = drag.current;
              setSel({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) });
            }}
            onMouseUp={() => (drag.current = null)}
          />
        )}
        <button className="btn primary" disabled={!img || !text.trim() || (!!busy && !busy.startsWith('Is hisse'))} onClick={() => void find()}>Font dhundo</button>
        {busy && <p className="hint" style={{ margin: 0 }}>{busy}</p>}
        {hits && (
          <div className="ff-hits">
            {hits.map((h) => (
              <div key={h.family} className="ff-hit">
                <span className="ff-sample" style={{ fontFamily: `"${h.family}"`, fontWeight: h.bold ? 800 : 400 }}>{text}</span>
                <span className="dim">{h.family}{h.bold ? ' Bold' : ''} · {Math.round(h.score * 100)}%</span>
                <button className="btn small" onClick={() => { onPick(h.family, h.bold); onClose(); }}>Ye lagao</button>
              </div>
            ))}
            {!hits.length && <p className="hint">Koi font nahi mila.</p>}
          </div>
        )}
        <p className="hint dim" style={{ margin: 0 }}>
          Sirf is computer pe installed fonts mein dhundta hai (naya font download nahi karta). Ek line, saaf text pe sabse achha; tedha / effects wala text galat aa sakta hai.
        </p>
      </div>
    </div>
  );
}
