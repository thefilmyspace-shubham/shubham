import { useRef, useState } from 'react';
import { commit, endLive, getState, live as liveSet, useStore } from '../store';
import type { Project as P } from '../model/types';
import { Clip, Project, SpeedCurve } from '../model/types';
import { CURVE_PRESETS, MAX_V, MIN_V, normalized } from '../model/speedcurve';
import { clipDuration, normalize } from '../model/timeline';
import { seek } from '../actions';

/** The clip and its linked audio get the same curve, so picture and sound stay together. */
function withCurve(p: Project, id: string, curve: SpeedCurve | undefined, linkage: boolean): Project {
  const c = p.clips.find((x) => x.id === id);
  if (!c) return p;
  const ids = new Set([id, ...(linkage && c.linkId ? p.clips.filter((x) => x.linkId === c.linkId).map((x) => x.id) : [])]);
  return { ...p, clips: p.clips.map((x) => (ids.has(x.id) ? { ...x, curve } : x)) };
}

const W = 260;
const H = 120;
// Log scale, 0.1x at the bottom, 10x at the top.
const yOf = (v: number) => H / 2 - (Math.log10(v) / 1) * (H / 2 - 6);
const vOf = (y: number) => Math.min(MAX_V, Math.max(MIN_V, Math.pow(10, (H / 2 - y) / (H / 2 - 6))));

/** Speed curve presets and a small editor: drag the dots up (faster) or down (slower). */
export function SpeedCurvePanel({ clip }: { clip: Clip }) {
  const settings = useStore((s) => s.settings);
  const playhead = useStore((s) => s.playhead);
  const [drag, setDrag] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const cv = clip.curve;
  const set = (curve: SpeedCurve | undefined) => commit((p) => normalize(withCurve(p, clip.id, curve, settings.linkage), settings));
  const pts = cv ? [...cv.pts].sort((a, b) => a.x - b.x) : [];
  const shown = cv ? normalized(cv) : [];
  // While dragging: show the change, land it in undo history once, on release.
  const before = useRef<P | null>(null);
  const live = (curve: SpeedCurve) => liveSet(normalize(withCurve(before.current ?? getState().project, clip.id, curve, settings.linkage), settings));
  const x = Math.min(1, Math.max(0, (playhead - clip.start) / Math.max(1e-6, clipDuration(clip))));

  return (
    <div className="speed-curve">
      <div className="anim-grid" role="group" aria-label="Speed curve">
        <button aria-pressed={!cv} onClick={() => set(undefined)}>Normal</button>
        {CURVE_PRESETS.map((c) => (
          <button key={c.name} aria-pressed={cv?.name === c.name} onClick={() => { set({ ...c, pts: c.pts.map((p) => ({ ...p })) }); seek(clip.start); }}>{c.name}</button>
        ))}
      </div>
      {cv && (
        <>
          <svg
            ref={svg}
            className="curve-graph"
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="Speed curve graph"
            onPointerMove={(e) => {
              if (drag === null || !svg.current) return;
              const r = svg.current.getBoundingClientRect();
              const y = ((e.clientY - r.top) / r.height) * H;
              const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
              const next = pts.map((p, i) => (i === drag ? { x: i === 0 ? 0 : i === pts.length - 1 ? 1 : Math.min(pts[i + 1].x - 0.02, Math.max(pts[i - 1].x + 0.02, px)), v: vOf(y) } : p));
              live({ name: 'Custom', pts: next });
            }}
            onPointerUp={() => {
              if (drag === null) return;
              setDrag(null);
              if (before.current) endLive(before.current);
              before.current = null;
            }}
            onDoubleClick={(e) => {
              // Double click on the line: add a point there.
              if (!svg.current) return;
              const r = svg.current.getBoundingClientRect();
              const px = (e.clientX - r.left) / r.width;
              const y = ((e.clientY - r.top) / r.height) * H;
              set({ name: 'Custom', pts: [...pts, { x: px, v: vOf(y) }].sort((a, b) => a.x - b.x) });
            }}
          >
            <line x1={0} x2={W} y1={yOf(1)} y2={yOf(1)} className="one" />
            <polyline points={shown.map((p) => `${p.x * W},${yOf(p.v * clip.speed)}`).join(' ')} />
            <line x1={x * W} x2={x * W} y1={0} y2={H} className="head" />
            {pts.map((p, i) => (
              <circle
                key={i}
                cx={p.x * W}
                cy={yOf(shown[i]?.v * clip.speed || p.v)}
                r={drag === i ? 7 : 5}
                onPointerDown={(e) => {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  e.stopPropagation();
                  before.current = getState().project;
                  setDrag(i);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (pts.length > 2 && i > 0 && i < pts.length - 1) set({ name: 'Custom', pts: pts.filter((_, j) => j !== i) });
                }}
              />
            ))}
            <text x={4} y={12}>10×</text>
            <text x={4} y={yOf(1) - 3}>1×</text>
            <text x={4} y={H - 4}>0.1×</text>
          </svg>
          <p className="hint" style={{ margin: 0 }}>
            Dot upar = tez, neeche = slow. Line pe double click = naya dot, dot pe right click = hatao. Clip ki lambai same rehti hai (Speed slider = average).
          </p>
        </>
      )}
    </div>
  );
}
