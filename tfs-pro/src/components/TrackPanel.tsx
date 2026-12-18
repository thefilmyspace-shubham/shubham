import { useEffect, useMemo, useRef, useState } from 'react';
import { commit, toast, useStore, viewTime } from '../store';
import { Clip, TrackBox } from '../model/types';
import { clipEnd } from '../model/timeline';
import { srcAt } from '../model/speedcurve';
import { clearTracking, followCandidates, followTrack, Motion, pointAt, setTracking, smoothTrack, steady, SteadyOpts } from '../model/tracking';
import { measureShake, openFrames, trackClip } from '../lib/tracker';
import { previewUrl, waitingForProxy } from '../lib/media';
import { Slider } from './Properties';

const DEFAULT_BOX: TrackBox = { x: 0.5, y: 0.5, w: 0.16, h: 0.16 };
/** Measured camera motion per clip (and its in / out), so trying another smoothness is instant. */
const shakeCache = new Map<string, Motion[]>();
const name = (c: Clip, media: { id: string; name: string }[]) =>
  c.text ? `T: ${c.text.text.slice(0, 24) || 'Text'}` : (media.find((m) => m.id === c.mediaId)?.name ?? 'Clip');

/**
 * CapCut-style Tracking: draw a box on the frame, track it through the clip, then make a text /
 * sticker / overlay follow it, or steady the clip (stabilize).
 */
export function TrackPanel({ clip }: { clip: Clip }) {
  const project = useStore((s) => s.project);
  const m = project.media.find((x) => x.id === clip.mediaId);
  const cache = useStore((s) => (m ? s.mediaCache[m.id] : undefined));
  const playhead = useStore(viewTime);
  const inClip = playhead >= clip.start && playhead < clipEnd(clip);
  const at = srcAt(clip, Math.min(clipEnd(clip) - 1e-3, Math.max(clip.start, playhead)));
  const [box, setBox] = useState<TrackBox>(clip.tracking?.box ?? DEFAULT_BOX);
  const [busy, setBusy] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState((m?.width || 16) / (m?.height || 9));
  const [frameErr, setFrameErr] = useState<string | null>(null);
  const others = useMemo(() => followCandidates(project, clip), [project, clip]);
  const [target, setTarget] = useState('');
  const [zoom, setZoom] = useState(110);
  const [autoZoom, setAutoZoom] = useState(true);
  const [mode, setMode] = useState<SteadyOpts['mode']>('smooth');
  const [strength, setStrength] = useState(60);
  const [smooth, setSmooth] = useState(clip.tracking?.smooth ?? 50);
  const [busyLabel, setBusyLabel] = useState('Track ho raha hai…');
  const url = m ? previewUrl(m, cache) : '';
  const t = clip.tracking;
  const drag = useRef<{ mode: 'new' | 'move'; x: number; y: number; start: TrackBox } | null>(null);

  // The frame under the playhead, drawn in the panel (refreshed when the playhead stops moving).
  useEffect(() => {
    if (!m || m.kind !== 'video' || !url || waitingForProxy(m, cache) || busy !== null) return;
    let gone = false;
    const id = setTimeout(async () => {
      try {
        const r = await openFrames(url);
        await r.read(at);
        if (gone) return r.close();
        const c = view.current;
        if (c) {
          c.width = r.w;
          c.height = r.h;
          c.getContext('2d')!.drawImage(r.canvas, 0, 0);
          setAspect(r.w / r.h);
        }
        r.close();
        setFrameErr(null);
      } catch (e) {
        setFrameErr(String((e as Error).message ?? e));
      }
    }, 150);
    return () => {
      gone = true;
      clearTimeout(id);
    };
  }, [url, at, busy, m, cache]);

  if (!m || m.kind !== 'video') return <div className="empty"><div className="hint">Tracking sirf video clip pe hota hai. Video clip select karo.</div></div>;
  if (waitingForProxy(m, cache)) return <div className="empty"><div className="hint">Preview ban raha hai… ban jaaye phir track karo.</div></div>;

  // Box drawing: drag on empty space draws a new box, drag inside the box moves it.
  const rel = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const inside = (p: { x: number; y: number }) => Math.abs(p.x - box.x) < box.w / 2 && Math.abs(p.y - box.y) < box.h / 2;

  const run = async () => {
    if (!inClip) return toast('Playhead ko is clip pe rakho: jis frame pe box banaya, wahan se track hoga');
    abort.current = new AbortController();
    setBusyLabel('Track ho raha hai…');
    setBusy(0);
    try {
      const res = await trackClip(clip, url, m.fps, box, at, setBusy, abort.current.signal);
      commit((p) => setTracking(p, clip.id, box, at, res.path, res.lostAt));
      toast(res.lostAt !== undefined ? `Track ${res.lostAt.toFixed(1)}s pe kho gaya — wahan tak ka path bana` : `Track ho gaya: ${res.path.length} frames`);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast(`Track nahi hua: ${(e as Error).message ?? e}`);
    } finally {
      setBusy(null);
      abort.current = null;
    }
  };

  const follow = () => {
    const id = target || others[0]?.id;
    if (!id) return;
    commit((p) => {
      const q = { ...p, clips: p.clips.map((c) => (c.id === clip.id && c.tracking ? { ...c, tracking: { ...c.tracking, smooth } } : c)) };
      return followTrack(q, clip.id, id);
    }, { selection: [id] });
    toast('Ab ye layer track ke saath chalegi (x / y keyframes bane)');
  };

  const steadyWith = (motion: Motion[], denoise: number) => {
    let used = 1;
    commit((p) => {
      const r = steady(p, clip.id, motion, { mode, strength, zoom: autoZoom ? undefined : zoom / 100, denoise });
      used = r.zoom;
      return r.project;
    });
    toast(`Stabilize ho gaya (zoom ${Math.round(used * 100)}%). Pasand na aaye to Undo.`);
  };

  /** Auto stabilize: measure the camera's shake over the whole picture (no box needed). */
  const autoStabilize = async () => {
    const key = `${clip.id}:${clip.in}:${clip.out}:${url}`;
    const known = shakeCache.get(key);
    if (known) return steadyWith(known, 0);
    abort.current = new AbortController();
    setBusyLabel('Camera ka hilna naap raha hoon…');
    setBusy(0);
    try {
      const motion = await measureShake(clip, url, m.fps, setBusy, abort.current.signal);
      shakeCache.set(key, motion);
      steadyWith(motion, 0);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast(`Stabilize nahi hua: ${(e as Error).message ?? e}`);
    } finally {
      setBusy(null);
      abort.current = null;
    }
  };

  // Path drawn over the frame, and where the point is now.
  const shown = t ? smoothTrack(t.path, smooth) : null;
  const now = shown ? pointAt(shown, at) : null;
  const pathD = shown?.map((q, i) => `${i ? 'L' : 'M'}${(q.x * 1000).toFixed(1)},${(q.y * 1000).toFixed(1)}`).join(' ');

  return (
    <div className="track-panel">
      <p className="hint">Frame pe jis cheez ko follow karna hai (chehra, logo, product) uske upar box banao, phir <b>Track karo</b>.</p>
      <div className="track-view" style={{ aspectRatio: String(aspect) }}
        onPointerDown={(e) => {
          if (busy !== null) return;
          const p = rel(e);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { mode: inside(p) ? 'move' : 'new', x: p.x, y: p.y, start: box };
          if (drag.current.mode === 'new') setBox({ x: p.x, y: p.y, w: 0.02, h: 0.02 });
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const p = rel(e);
          if (d.mode === 'move') setBox({ ...d.start, x: d.start.x + p.x - d.x, y: d.start.y + p.y - d.y });
          else setBox({ x: (p.x + d.x) / 2, y: (p.y + d.y) / 2, w: Math.max(0.02, Math.abs(p.x - d.x)), h: Math.max(0.02, Math.abs(p.y - d.y)) });
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          // A click without a drag puts a box of the usual size there.
          if (d?.mode === 'new') setBox((b) => (b.w < 0.03 && b.h < 0.03 ? { ...b, w: DEFAULT_BOX.w, h: DEFAULT_BOX.h * aspect } : b));
        }}
      >
        <canvas ref={view} />
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
          {pathD && <path d={pathD} className="track-path" vectorEffect="non-scaling-stroke" />}
          {now && <circle cx={now.x * 1000} cy={now.y * 1000} r={6} className="track-dot" vectorEffect="non-scaling-stroke" />}
          <rect x={(box.x - box.w / 2) * 1000} y={(box.y - box.h / 2) * 1000} width={box.w * 1000} height={box.h * 1000} className="track-box" vectorEffect="non-scaling-stroke" />
        </svg>
        {frameErr && <div className="offline">Frame nahi dikh raha: {frameErr}</div>}
      </div>
      {busy !== null ? (
        <div className="track-busy">
          <div className="bar"><div style={{ width: `${busy * 100}%` }} /></div>
          <span>{busyLabel} {Math.round(busy * 100)}%</span>
          <button className="btn" onClick={() => abort.current?.abort()}>Roko</button>
        </div>
      ) : (
        <div className="row-btns">
          <button className="btn primary" onClick={run} disabled={!inClip}>Track karo</button>
          {t && <button className="btn" onClick={() => commit((p) => clearTracking(p, clip.id))}>Track hatao</button>}
        </div>
      )}
      {!inClip && <p className="hint">Playhead is clip ke upar laao.</p>}
      {t && (
        <>
          <p className="hint">
            Track: {t.path.length} frames
            {t.lostAt !== undefined && <> · {t.lostAt.toFixed(1)}s pe kho gaya (cheez chhup gayi ya frame se bahar). Box thoda bada / alag jagah banao aur dobara try karo.</>}
          </p>
          <div className="field">
            <div style={{ fontWeight: 600 }}>Follow karao</div>
            {others.length ? (
              <>
                <select value={target || others[0].id} onChange={(e) => setTarget(e.target.value)} aria-label="Kaun si layer follow kare">
                  {others.map((c) => <option key={c.id} value={c.id}>{name(c, project.media)}</option>)}
                </select>
                <Slider label="Smooth (jhatke kam)" unit="%" value={smooth} min={0} max={100} step={1} reset={50} onChange={(v) => setSmooth(v)} />
                <button className="btn" onClick={follow}>Is layer ko track pe chalao</button>
                <p className="hint">Layer ki apni jagah se, track jitna hi hilegi. Text kaanpe to Smooth badhao aur dobara dabao. Uske purane x / y keyframes hat jaayenge.</p>
              </>
            ) : (
              <p className="hint">Is clip ke time pe koi text / sticker / overlay nahi hai. Pehle text ya overlay daalo.</p>
            )}
          </div>
        </>
      )}
      <div className="field">
        <div style={{ fontWeight: 600 }}>Stabilize (camera ka hilna kam)</div>
        <div className="seg" role="group" aria-label="Stabilize mode">
          <button aria-pressed={mode === 'smooth'} onClick={() => setMode('smooth')}>Smooth</button>
          <button aria-pressed={mode === 'lock'} onClick={() => setMode('lock')}>Tripod (bilkul tika)</button>
        </div>
        {mode === 'smooth' && <Slider label="Smoothness" unit="%" value={strength} min={0} max={100} step={1} reset={60} onChange={(v) => setStrength(v)} />}
        <label className="check"><input type="checkbox" checked={autoZoom} onChange={(e) => setAutoZoom(e.target.checked)} /> Auto zoom (kinare na dikhen)</label>
        {!autoZoom && <Slider label="Zoom" unit="%" value={zoom} min={100} max={150} step={1} reset={110} onChange={(v) => setZoom(v)} />}
        <div className="row-btns">
          <button className="btn primary" disabled={busy !== null} onClick={() => void autoStabilize()}>Auto stabilize</button>
          {t && <button className="btn" disabled={busy !== null} onClick={() => steadyWith(t.path, 8)}>Box se stabilize</button>}
        </div>
        <p className="hint">Auto: poori picture se camera ka hilna (khiskna aur ghoomna) naapta hai, chalti cheezein (log) chhod deta hai. Smooth = camera ki chaal rehti hai, jhatke jaate hain. Tripod = picture bilkul tiki. Box se = box wali cheez pe tikao.</p>
      </div>
      <p className="hint dim">Point tracking (box ka template match). Cheez ka size / rotation follow nahi hota, aur chhupne pe track ruk jaata hai.</p>
    </div>
  );
}

