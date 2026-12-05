import { useRef, useState } from 'react';
import { curveFn, hueColor } from '../../model/color';
import { Correction, CurvePts, Curves } from '../../model/types';
import { editNode } from './edit';

type CurveId = keyof Curves;
const LINE: CurveId[] = ['y', 'r', 'g', 'b'];
const MODES: [string, string, CurveId[]][] = [
  ['rgb', 'RGB · Luma', LINE],
  ['hueSat', 'Hue vs Sat', ['hueSat']],
  ['hueHue', 'Hue vs Hue', ['hueHue']],
  ['lumSat', 'Luma vs Sat', ['lumSat']],
];
const COLOR: Record<CurveId, string> = { y: '#ECEDEF', r: '#FF5A5A', g: '#55D17A', b: '#5A9BFF', hueSat: '#F0C85A', hueHue: '#F0C85A', lumSat: '#F0C85A' };
const flat = (id: CurveId) => id === 'hueSat' || id === 'hueHue' || id === 'lumSat';
const kindOf = (id: CurveId) => (id === 'hueSat' || id === 'hueHue' ? 'periodic' : id === 'lumSat' ? 'flat' : 'line');
const start = (id: CurveId): CurvePts => (flat(id) ? [] : [[0, 0], [1, 1]]);

const HINTS: Record<string, string> = {
  rgb: 'Click = point, kheecho = badlo, double click = hatao. Y = poori roshni, R G B = ek rang.',
  hueSat: 'Jis rang ki saturation badalni hai, us rang pe point upar (zyada) ya neeche (kam). Beech ki line = jaisa hai.',
  hueHue: 'Ek rang ko doosre rang ki taraf ghumao (jaise hare patte thode peele). Beech ki line = jaisa hai.',
  lumSat: 'Kaale ya roshan hisson ki saturation alag se: left = shadows, right = highlights.',
};

/** Curves: RGB + Luma, Hue vs Sat, Hue vs Hue, Luma vs Sat. */
export function CurvesPanel({ clipId, node, c }: { clipId: string; node: number; c: Correction }) {
  const [mode, setMode] = useState('rgb');
  const [ch, setCh] = useState<CurveId>('y');
  const ids = MODES.find((m) => m[0] === mode)![2];
  const id = ids.includes(ch) ? ch : ids[0];
  const curves = c.curves ?? {};
  const pts = curves[id] ?? start(id);
  const set = (next: CurvePts | undefined, final: boolean) =>
    editNode(clipId, node, (x) => ({ curves: { ...(x.curves ?? {}), [id]: next } }), final);

  return (
    <div className="curves-panel">
      <div className="seg" role="group" aria-label="Curve type">
        {MODES.map(([m, label]) => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{label}</button>)}
      </div>
      <div className="curve-row">
        <CurveEditor id={id} pts={pts} others={mode === 'rgb' ? LINE.filter((x) => x !== id && curves[x]).map((x) => [x, curves[x]!] as [CurveId, CurvePts]) : []} onChange={set} />
        <div className="curve-side">
          {mode === 'rgb' && (
            <div className="seg vertical" role="group" aria-label="Channel">
              {LINE.map((x) => (
                <button key={x} aria-pressed={id === x} style={{ color: COLOR[x] }} onClick={() => setCh(x)}>{x === 'y' ? 'Y' : x.toUpperCase()}</button>
              ))}
            </div>
          )}
          <button className="btn small" disabled={!curves[id]} onClick={() => set(undefined, true)}>Ye curve reset</button>
          <button className="btn small" disabled={!c.curves} onClick={() => editNode(clipId, node, () => ({ curves: undefined }), true)}>Saare reset</button>
          {mode === 'rgb' && id === 'y' && (
            <button className="btn small" title="Halka S curve: contrast" onClick={() => set([[0, 0], [0.25, 0.2], [0.75, 0.8], [1, 1]], true)}>S-curve</button>
          )}
        </div>
      </div>
      <p className="hint dim" style={{ margin: 0 }}>{HINTS[mode]}</p>
    </div>
  );
}

const W = 260, H = 180;

function CurveEditor({ id, pts, others, onChange }: { id: CurveId; pts: CurvePts; others: [CurveId, CurvePts][]; onChange: (p: CurvePts | undefined, final: boolean) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; pts: CurvePts } | null>(null);
  const isFlat = flat(id);
  const periodic = kindOf(id) === 'periodic';
  const sorted = [...pts].sort((a, b) => a[0] - b[0]);
  const path = (p: CurvePts, k: CurveId) => {
    if (!p.length) return `M0 ${H / 2} L${W} ${H / 2}`;
    const f = curveFn(p, kindOf(k));
    let d = '';
    for (let i = 0; i <= 64; i++) {
      const x = i / 64;
      d += `${i ? 'L' : 'M'}${(x * W).toFixed(1)} ${((1 - Math.max(0, Math.min(1, f(x)))) * H).toFixed(1)}`;
    }
    return d;
  };
  const toPt = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
  };
  const isEnd = (i: number) => !isFlat && (i === 0 || i === sorted.length - 1);
  // Hue curves show the hues along the bottom; Luma vs Sat shows dark to bright.
  const band = periodic
    ? Array.from({ length: 13 }, (_, i) => {
        const c = hueColor(i / 12, 0.3, 0.5);
        return `rgb(${c.map((v) => Math.round(v * 255)).join(',')}) ${(i / 12) * 100}%`;
      }).join(', ')
    : id === 'lumSat'
      ? '#000 0%, #fff 100%'
      : '';

  return (
    <div className="curve-box">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`${id} curve`}
        onPointerDown={(e) => {
          if ((e.target as Element).tagName === 'circle') return;
          const p = toPt(e);
          const next = [...sorted, p].sort((a, b) => a[0] - b[0]);
          drag.current = { i: next.indexOf(p), pts: next };
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(next, false);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const [x, y] = toPt(e);
          const next = d.pts.map((q) => [...q] as [number, number]);
          // End points of the straight curves move only up and down.
          const lo = d.i > 0 ? next[d.i - 1][0] + 0.01 : 0;
          const hi = d.i < next.length - 1 ? next[d.i + 1][0] - 0.01 : 1;
          next[d.i] = [isEnd(d.i) ? next[d.i][0] : Math.max(lo, Math.min(hi, x)), y];
          d.pts = next;
          onChange(next, false);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (d) onChange(d.pts, true);
        }}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} className="curve-grid">
            <line x1={g * W} x2={g * W} y1={0} y2={H} />
            <line y1={g * H} y2={g * H} x1={0} x2={W} />
          </g>
        ))}
        {!isFlat && <line className="curve-diag" x1={0} y1={H} x2={W} y2={0} />}
        {isFlat && <line className="curve-diag" x1={0} y1={H / 2} x2={W} y2={H / 2} />}
        {others.map(([k, p]) => <path key={k} d={path(p, k)} stroke={COLOR[k]} strokeOpacity={0.35} fill="none" />)}
        <path d={path(sorted, id)} stroke={COLOR[id]} strokeWidth={2} fill="none" />
        {sorted.map((p, i) => (
          <circle
            key={i}
            cx={p[0] * W}
            cy={(1 - p[1]) * H}
            r={5}
            fill={COLOR[id]}
            onPointerDown={(e) => {
              e.stopPropagation();
              drag.current = { i, pts: sorted };
              (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
            }}
            onDoubleClick={() => {
              if (isEnd(i)) return;
              const next = sorted.filter((_, j) => j !== i);
              onChange(next.length ? next : undefined, true);
            }}
          />
        ))}
      </svg>
      {band && <div className="curve-band" style={{ background: `linear-gradient(90deg, ${band})` }} />}
    </div>
  );
}
