import { useRef } from 'react';
import { hueColor, hueOf, NEUTRAL_WHEELS, ZERO_WHEEL } from '../../model/color';
import { Correction, Wheel, Wheels } from '../../model/types';
import { editNode } from './edit';

const NAMES: [keyof Wheels, string, string][] = [
  ['lift', 'Lift', 'Shadows (kaale hisse)'],
  ['gamma', 'Gamma', 'Mid-tones (beech ke)'],
  ['gain', 'Gain', 'Highlights (roshan hisse)'],
  ['offset', 'Offset', 'Poori picture'],
];

let disc: string | null = null;
/** The colour disc behind every wheel (drawn once): hue around, more colour outwards. */
function discImage(): string {
  if (disc) return disc;
  const n = 120;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const y = 1 - (j / (n - 1)) * 2;
      const r = Math.hypot(x, y);
      const o = (j * n + i) * 4;
      if (r > 1) continue;
      // Same direction maths as the grade: x is the Cb push, y the Cr push.
      const h = hueOf(x, y);
      const rgb = hueColor(h, 0.28 * r, 0.42);
      img.data.set([rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, 255], o);
    }
  ctx.putImageData(img, 0, 0);
  disc = c.toDataURL();
  return disc;
}

/** One wheel: drag the dot to push a colour, drag the ring slider for brightness. Double click resets. */
export function WheelControl({ name, hint, w, onChange }: { name: string; hint: string; w: Wheel; onChange: (w: Wheel, final: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const bg = discImage();
  const at = (e: React.PointerEvent, final: boolean) => {
    const r = ref.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    // Shift: fine control near the centre.
    const k = e.shiftKey ? 0.25 : 1;
    onChange({ ...w, x: Math.round(x * k * 1000) / 1000, y: Math.round(y * k * 1000) / 1000 }, final);
  };
  const amount = Math.round(Math.hypot(w.x, w.y) * 100);
  return (
    <div className="wheel" title={hint}>
      <div className="wheel-head"><b>{name}</b><span className="val">{w.m >= 0 ? '+' : ''}{w.m.toFixed(2)}{amount ? ` · ${amount}%` : ''}</span></div>
      <div
        ref={ref}
        className="wheel-disc"
        role="slider"
        aria-label={`${name} colour`}
        aria-valuenow={amount}
        tabIndex={0}
        style={{ backgroundImage: `url(${bg})` }}
        onDoubleClick={() => onChange({ ...w, x: 0, y: 0 }, true)}
        onPointerDown={(e) => {
          drag.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          at(e, false);
        }}
        onPointerMove={(e) => drag.current && at(e, false)}
        onPointerUp={(e) => {
          if (!drag.current) return;
          drag.current = false;
          at(e, true);
        }}
      >
        <span className="wheel-cross" />
        <span className="wheel-dot" style={{ left: `${50 + w.x * 50}%`, top: `${50 - w.y * 50}%` }} />
      </div>
      <input
        type="range"
        aria-label={`${name} master`}
        min={-1}
        max={1}
        step={0.01}
        value={w.m}
        onChange={(e) => onChange({ ...w, m: Number(e.target.value) }, false)}
        onPointerUp={(e) => onChange({ ...w, m: Number((e.target as HTMLInputElement).value) }, true)}
        onKeyUp={(e) => onChange({ ...w, m: Number((e.target as HTMLInputElement).value) }, true)}
        onDoubleClick={() => onChange({ ...w, m: 0 }, true)}
      />
    </div>
  );
}

export function WheelsPanel({ clipId, node, c }: { clipId: string; node: number; c: Correction }) {
  const wheels = c.wheels ?? NEUTRAL_WHEELS;
  return (
    <div className="wheels-panel">
      <div className="wheels">
        {NAMES.map(([k, name, hint]) => (
          <WheelControl key={k} name={name} hint={hint} w={wheels[k] ?? ZERO_WHEEL}
            onChange={(w, final) => editNode(clipId, node, (x) => ({ wheels: { ...(x.wheels ?? NEUTRAL_WHEELS), [k]: w } }), final)} />
        ))}
      </div>
      <div className="inline">
        <button className="btn small" disabled={!c.wheels} onClick={() => editNode(clipId, node, () => ({ wheels: undefined }), true)}>Wheels reset</button>
        <span className="hint dim">Dot ghumao = rang, neeche slider = roshni. Shift = bareek. Double click = reset.</span>
      </div>
    </div>
  );
}
