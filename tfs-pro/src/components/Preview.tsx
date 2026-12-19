import { compCamAt, layer3dCss, layerBlur, layerDepth } from '../model/three';
import { cameraToolStep } from './CameraPanel';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { commit, getState, setState, useStore, viewTime } from '../store';
import { ASPECT_SIZE, Aspect, Clip, MediaItem, Project } from '../model/types';
import { clipDuration, clipEnd, projectDuration } from '../model/timeline';
import { STROKE, wrapText } from '../model/export';
import { seek, togglePlay } from '../actions';
import { fmtTime } from '../lib/time';
import { IconPause, IconPlay } from './Icons';
import { previewUrl, waitingForProxy } from '../lib/media';
import { setValueAt, transformAt, uses3d, valueAt } from '../model/keyframes';
import { renderClips } from '../model/transitions';
import { bakeAnim } from '../model/animations';
import { speedAt, srcAt } from '../model/speedcurve';
import { bakeGrade, gradeStages, isGraded, windowNode, windowOffset } from '../model/color';
import { useLut } from '../lib/luts';
import { GradeCanvas, MAX_STEPS } from './GradeCanvas';
import { activeEffects, fxFrame } from '../model/effects';
import { fxTiming, unitCount, unitState } from '../model/textfx';
import { activeWord, isLit, POP_SCALE, wordStarts } from '../model/karaoke';
import { QUALITY_SIZE, setPerf } from '../lib/perf';
import { drawMask, maskDataUrl } from '../lib/maskImage';
import { Resizer } from './Resizer';
import { pixelAt } from '../lib/frames';
import { cutoutUrls, subscribeCutouts } from '../lib/segment';
import { cutoutIndex } from '../model/cutout';

/** FFmpeg colours like "#000000@0.6" become CSS rgba(). */
export function cssColor(c: string): string {
  const [hex, a] = c.split('@');
  if (a === undefined || !/^#[0-9a-f]{6}$/i.test(hex)) return c;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Drives the playhead from the wall clock while playing. */
function usePlaybackClock() {
  const playing = useStore((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const s = getState();
      const end = projectDuration(s.project);
      const t = s.playhead + (now - last) / 1000;
      last = now;
      if (t >= end) {
        setState({ playhead: end, playing: false });
        return;
      }
      setState({ playhead: t });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}

/** Keeps one <video>/<audio> element in step with the timeline. */
function syncElement(el: HTMLMediaElement, c: Clip, playhead: number, playing: boolean, volume: number) {
  const active = playhead >= c.start && playhead < clipEnd(c);
  const still = c.freeze !== undefined;
  // Transitions can reach before the file's first frame: hold the first frame there.
  const want = still ? Math.max(0, c.freeze!) : Math.max(0, srcAt(c, Math.max(c.start, playhead)));
  el.playbackRate = Math.min(16, Math.max(0.0625, speedAt(c, playhead)));
  el.volume = Math.max(0, Math.min(1, volume));
  el.muted = volume <= 0;
  if (!active) {
    if (!el.paused) el.pause();
    // Pre-roll: park the upcoming clip on its first frame so the cut is seamless.
    const park = still ? want : Math.max(0, c.in);
    if (Math.abs(el.currentTime - park) > 0.05 && el.readyState > 0) el.currentTime = park;
    return;
  }
  const drift = Math.abs(el.currentTime - want);
  if (!playing || still) {
    if (!el.paused) el.pause();
    if (drift > 0.02) el.currentTime = want;
    return;
  }
  if (drift > 0.25) el.currentTime = want;
  if (el.paused) el.play().catch(() => undefined);
}

function VisualClip({ c, m, project, selected, sound, z }: {
  c: Clip; m: MediaItem | undefined; project: Project; selected: boolean;
  /** Stacking order (3D layers are sorted by depth). */
  z: number;
  /** The clip's own time on the timeline: its sound plays only there, not over a transition. */
  sound: [number, number];
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  // Colour grade: adjustments + the user's LUT baked into one LUT (the export uses the same one).
  const userLut = useLut(c.color?.lut?.path);
  const bypass = useStore((s) => s.gradeBypass);
  const colorPage = useStore((s) => s.page === 'color');
  const split = useStore((s) => colorPage && selected && s.gradeSplit);
  // Color page: the qualifier's selection in colour, the rest grey.
  const highlight = useStore((s) => (colorPage && selected && s.qualView ? s.colorNode : 0));
  // Power windows: the grade in steps, a windowed step only inside its window (same steps as the export).
  const windowed = !bypass && !highlight && !!windowNode(c.color);
  const lut = useMemo(
    () => (!windowed && !bypass && c.color && (isGraded(c.color) || highlight) ? bakeGrade(c.color, userLut.lut, undefined, { highlight }) : undefined),
    [c.color, userLut.lut, bypass, highlight, windowed],
  );
  const winW = m?.width || ASPECT_SIZE[project.aspect].w, winH = m?.height || ASPECT_SIZE[project.aspect].h;
  const stepsBase = useMemo(() => {
    if (!windowed || !c.color) return undefined;
    const kk = Math.min(1, 480 / Math.max(winW, winH));
    return gradeStages(c.color).slice(0, MAX_STEPS).map((st) => ({
      lut: bakeGrade(st.grade, userLut.lut),
      mask: st.window ? drawMask(st.window, winW * kk, winH * kk, 'gray') : undefined,
      window: st.window,
    }));
  }, [windowed, c.color, userLut.lut, winW, winH]);
  const [gradeFailed, setGradeFailed] = useState(false);
  const quality = useStore((s) => s.perf.quality);
  const playhead = useStore(viewTime);
  const playing = useStore((s) => s.playing);
  const cache = useStore((s) => (m ? s.mediaCache[m.id] : undefined));
  // AI cutout: the person's mask frames (loaded once, kept in memory).
  const cutUrls = useSyncExternalStore(subscribeCutouts, () => cutoutUrls(c.cutout));
  const track = project.tracks.find((t) => t.id === c.trackId)!;
  const active = playhead >= c.start && playhead < clipEnd(c);
  const { w: W, h: H } = ASPECT_SIZE[project.aspect];

  useEffect(() => {
    const el = ref.current;
    const audible = !track.muted && playhead >= sound[0] && playhead < sound[1];
    if (el) syncElement(el, c, playhead, playing, audible ? valueAt(c, 'volume', playhead) : 0);
  });

  const t = transformAt(bakeAnim(c), playhead);
  // 3D layer: seen through the comp camera (same matrix as the export).
  const stageW = useStore((s) => s.stageW);
  const camNow = t.d3 ? compCamAt(project.camera, playhead) : undefined;
  const d3 = t.d3 ? layer3dCss(t, camNow, project.camera?.poi ?? true, W, H, (stageW || W) / W) : null;
  // Focus blur (camera depth of field), in screen px.
  const soft = t.d3 ? layerBlur(t, camNow, project.camera?.poi ?? true, W, H) * ((stageW || W) / W) : 0;
  const base = {
    left: d3 ? '50%' : `calc(50% + ${t.x * 100}%)`,
    top: d3 ? '50%' : `calc(50% + ${t.y * 100}%)`,
    opacity: t.opacity,
    transform: d3 ? d3.transform : `translate(-50%, -50%) rotate(${t.rotation}deg)${t.flip ? ' scaleX(-1)' : ''}`,
    visibility: active && !track.hidden ? 'visible' : 'hidden',
    zIndex: d3 ? undefined : z,
  } as React.CSSProperties;
  const in3d = (el: React.ReactElement) =>
    d3 ? <div className="persp3d" style={{ perspective: `${d3.perspective}px`, zIndex: z, filter: soft > 0.3 ? `blur(${soft.toFixed(2)}px)` : undefined }}>{el}</div> : el;

  if (c.text) {
    return in3d(
      <div
        className={`layer text${selected ? ' selected' : ''}`}
        data-clip={c.id}
        style={{
          ...base,
          fontSize: `${c.text.size * t.scale * 100}cqh`,
          color: c.text.color,
          fontWeight: c.text.bold ? 700 : 400,
          fontFamily: `"${c.text.font.replace(/"/g, '')}", 'Baloo 2', 'Nirmala UI', var(--font)`,
          lineHeight: 1.15,
          background: c.text.background ? cssColor(c.text.background) : undefined,
          padding: c.text.background ? '0.1em 0.3em' : undefined,
          textShadow: c.text.background || c.text.stroke ? undefined : '0 2px 8px rgba(0,0,0,0.5)',
          // Outline drawn outside the letters (half of it is covered by the fill), like FFmpeg's borderw.
          WebkitTextStroke: c.text.stroke ? `${STROKE * 2}em ${c.text.stroke}` : undefined,
          paintOrder: c.text.stroke ? 'stroke fill' : undefined,
        }}
      >
        {c.text.fx ? <FxText c={c} lines={wrapText(c.text.text, c.text.size * t.scale * H, W)} local={playhead - c.start} /> : c.text.karaoke ? <KaraokeText c={c} lines={wrapText(c.text.text, c.text.size * t.scale * H, W)} local={playhead - c.start} /> : wrapText(c.text.text, c.text.size * t.scale * H, W)}
      </div>
    );
  }
  if (!m) return null;
  const mw = m.width || W;
  const mh = m.height || H;
  const fit = Math.min(W / mw, H / mh) * t.scale;
  const size = { width: `${((mw * fit) / W) * 100}%`, height: `${((mh * fit) / H) * 100}%` };
  const url = previewUrl(m, cache);
  // Video effects of this moment (clip time), same maths as the export.
  const hasFx = activeEffects(c.effects).length > 0;
  const fx = hasFx ? fxFrame(c.effects, playhead - c.start) : undefined;
  // A window that follows the tracking moves with the picture.
  const srcNow = srcAt(c, Math.max(c.start, playhead));
  const steps = stepsBase?.map((st) => {
    const o = st.window ? windowOffset(st.window, c.tracking, srcNow) : { x: 0, y: 0 };
    return { lut: st.lut, mask: st.mask, off: [o.x, o.y] as [number, number] };
  });
  const showGrade = (!!lut || !!steps?.length || (hasFx && !bypass)) && !gradeFailed && m.url && !cache?.offline && !waitingForProxy(m, cache);
  // Mask: drawn small for the preview (the export draws it at full size, same shape).
  const k = Math.min(1, 480 / Math.max(mw, mh));
  const maskUrl = c.mask ? maskDataUrl(c.mask, mw * k, mh * k) : undefined;
  const cutUrl = c.cutout && cutUrls?.length ? cutUrls[cutoutIndex(c.cutout, srcNow)] : undefined;
  const maskStyle = maskLayers(maskUrl, cutUrl, c.cutout?.invert);
  return in3d(
    <div className={`layer${selected ? ' selected' : ''}${showGrade ? ' graded' : ''}`} data-clip={c.id} style={{ ...base, ...size, ...maskStyle }}>
      {!m.url || cache?.offline ? (
        <div className="offline">Media offline: {m.name}<br /><small>Media panel mein Relink dabao</small></div>
      ) : m.kind === 'image' ? (
        <img ref={imgRef} src={url} alt="" draggable={false} crossOrigin="anonymous" />
      ) : waitingForProxy(m, cache) ? (
        <div className="offline">Preview ban raha hai… {Math.round(cache?.pct ?? 0)}%<br /><small>{m.name}</small></div>
      ) : (
        <video key={url} ref={ref} src={url} preload="auto" playsInline crossOrigin="anonymous" />
      )}
      {split && showGrade && <div className="split-line"><span>Before</span><span>After</span></div>}
      {showGrade && <GradeCanvas source={m.kind === 'image' ? imgRef : ref} lut={lut} steps={steps} fx={bypass ? undefined : fx} maxSize={QUALITY_SIZE[quality]} split={split ? 0.5 : -1} onFail={(why) => { console.warn('grade preview off:', why); setGradeFailed(true); }} />}
    </div>
  );
}

/** CSS mask layers: the shape and the person (inverted: everything but the person), shown where both are. */
function maskLayers(shape?: string, cut?: string, invert?: boolean): React.CSSProperties {
  const layers: [string, string, string][] = []; // image, operator, -webkit- operator
  if (shape) layers.push([`url(${shape})`, 'intersect', 'source-in']);
  if (cut) {
    layers.push([`url(${cut})`, invert ? 'exclude' : 'intersect', invert ? 'xor' : 'source-in']);
    if (invert) layers.push(['linear-gradient(#000, #000)', 'add', 'source-over']);
  }
  if (!layers.length) return {};
  const img = layers.map((l) => l[0]).join(', ');
  const size = layers.map(() => '100% 100%').join(', ');
  return {
    maskImage: img, maskSize: size, maskRepeat: 'no-repeat', maskComposite: layers.map((l) => l[1]).join(', '),
    WebkitMaskImage: img, WebkitMaskSize: size, WebkitMaskRepeat: 'no-repeat', WebkitMaskComposite: layers.map((l) => l[2]).join(', '),
  };
}

/** Letter / word / line animation: every piece is a span with its own fade, move and size (same maths as the export). */
function FxText({ c, lines, local }: { c: Clip; lines: string; local: number }) {
  const fx = c.text!.fx!;
  const rows = lines.split('\n');
  const tm = fxTiming(fx, unitCount(lines, fx.unit), clipDuration(c));
  let i = 0;
  const piece = (text: string, key: string | number) => {
    const st = unitState(fx, tm, i++, local);
    return (
      <span key={key} className="fxu" style={{ opacity: st.opacity, transform: `translate(${st.dx}em, ${st.dy}em) scale(${st.scale})${st.rot ? ` translateY(-0.35em) rotate(${st.rot}deg) translateY(0.35em)` : ''}` }}>
        {text}
      </span>
    );
  };
  return (
    <>
      {rows.map((row, r) => (
        <span key={r} style={{ display: 'block' }}>
          {!row.trim()
            ? row
            : fx.unit === 'line'
            ? piece(row.trim(), 0)
            : row.split(/\s+/).filter(Boolean).map((w, j) => (
                <span key={j}>
                  {j > 0 && ' '}
                  {fx.unit === 'word' ? piece(w, 'w') : [...w].map((ch, k) => piece(ch, k))}
                </span>
              ))}
        </span>
      ))}
    </>
  );
}

/** Karaoke caption: words as spans, the spoken one (or all spoken, Fill) in the highlight colour. */
function KaraokeText({ c, lines, local }: { c: Clip; lines: string; local: number }) {
  const k = c.text!.karaoke!;
  const rows = lines.split('\n').map((l) => l.split(/\s+/).filter(Boolean));
  const starts = wordStarts(c, rows.flat().length);
  const active = activeWord(starts, local);
  let i = 0;
  return (
    <>
      {rows.map((row, r) => (
        <span key={r} style={{ display: 'block' }}>
          {row.map((w, j) => {
            const n = i++;
            const lit = isLit(k.mode, n, active);
            return (
              <span key={j}>
                {j > 0 && ' '}
                <span className="kw" style={{ color: lit ? k.color : undefined, transform: lit && k.mode === 'pop' ? `scale(${POP_SCALE})` : undefined }}>{w}</span>
              </span>
            );
          })}
        </span>
      ))}
    </>
  );
}

function AudioClip({ c, m, muted }: { c: Clip; m: MediaItem; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const cache = useStore((s) => s.mediaCache[m.id]);
  const playhead = useStore(viewTime);
  const playing = useStore((s) => s.playing);
  useEffect(() => {
    const el = ref.current;
    if (el) syncElement(el, c, playhead, playing, muted ? 0 : valueAt(c, 'volume', playhead));
  });
  if (!m.url || waitingForProxy(m, cache)) return null;
  const url = previewUrl(m, cache);
  return <audio key={url} ref={ref} src={url} preload="auto" />;
}

/** Only mount media for clips near the playhead so long timelines stay light. */
const WINDOW_BEFORE = 1;
const WINDOW_AFTER = 4;

/** Ids in draw order at time T: bottom track first, runs of 3D layers sorted by depth (far first). */
function drawOrder(project: Project, drawn: Clip[], T: number): string {
  const tracks = project.tracks.filter((t) => t.kind !== 'audio').reverse();
  const list = tracks.flatMap((t) => drawn.filter((c) => c.trackId === t.id && !c.disabled).sort((a, b) => a.start - b.start));
  const { w: W, h: H } = ASPECT_SIZE[project.aspect];
  const cam = compCamAt(project.camera, T);
  const poi = project.camera?.poi ?? true;
  const out: string[] = [];
  let run: Clip[] = [];
  const flush = () => {
    const depth = (c: Clip) => (T >= c.start && T < clipEnd(c) ? layerDepth(transformAt(bakeAnim(c), T), cam, poi, W, H) : 0);
    run.map((c, i) => ({ c, i, d: depth(c) })).sort((a, b) => b.d - a.d || a.i - b.i).forEach((x) => out.push(x.c.id));
    run = [];
  };
  for (const c of list) {
    if (uses3d(bakeAnim(c))) run.push(c);
    else {
      flush();
      out.push(c.id);
    }
  }
  flush();
  return out.join(',');
}

function Layers({ stage }: { stage: React.RefObject<HTMLDivElement | null> }) {
  const project = useStore((s) => s.project);
  const playhead = useStore((s) => Math.floor(viewTime(s)));
  const selection = useStore((s) => s.selection);
  const near = (c: Clip) => clipEnd(c) > playhead - WINDOW_BEFORE && c.start < playhead + 1 + WINDOW_AFTER;
  // Picture clips as drawn, stretched over their transitions.
  const drawn = useMemo(() => renderClips(project, project.fps), [project]);

  // Bottom track first so the top track draws above it.
  const visual = project.tracks.filter((t) => t.kind !== 'audio').reverse();
  const media = (c: Clip) => project.media.find((m) => m.id === c.mediaId);
  // Draw order: bottom track first; 3D layers next to each other in the stack are sorted far-to-near (like After Effects).
  const order = useStore((s) => drawOrder(s.project, drawn, viewTime(s)));
  const zOf = useMemo(() => new Map(order.split(',').map((id, i) => [id, i + 1] as const)), [order]);
  const drag = useRef<{ id: string; x: number; y: number; ox: number; oy: number; before: Project } | null>(null);
  const camDrag = useRef<{ x: number; y: number; tool: 'orbit' | 'xy' | 'z'; moved: boolean; dx: number; dy: number } | null>(null);

  return (
    <div
      style={{ position: 'absolute', inset: 0 }}
      onPointerDown={(e) => {
        const s = getState();
        // Camera tool (Camera panel): drag moves the comp camera instead of a clip.
        if (s.camTool !== 'off' && s.cameraOpen && stage.current) {
          e.currentTarget.setPointerCapture(e.pointerId);
          camDrag.current = { x: e.clientX, y: e.clientY, tool: e.button === 1 ? 'xy' : e.button === 2 ? 'z' : s.camTool, moved: false, dx: 0, dy: 0 };
          return;
        }
        // Drag the selected clip around the frame.
        const target = (e.target as HTMLElement).closest('[data-clip]') as HTMLElement | null;
        const id = target?.dataset.clip;
        if (!id) {
          setState({ selection: [] });
          return;
        }
        if (!s.selection.includes(id)) setState({ selection: [id] });
        if (!stage.current) return;
        const c = s.project.clips.find((x) => x.id === id)!;
        const t = transformAt(c, s.playhead);
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id, x: e.clientX, y: e.clientY, ox: t.x, oy: t.y, before: s.project };
      }}
      onPointerMove={(e) => {
        const cd = camDrag.current;
        if (cd && stage.current) {
          const r = stage.current.getBoundingClientRect();
          // Totals from where the drag began (each step is applied to the camera as it was then).
          cd.dx = (e.clientX - cd.x) / r.width;
          cd.dy = (e.clientY - cd.y) / r.height;
          cameraToolStep(cd.tool, cd.dx, cd.dy, false);
          cd.moved = true;
          return;
        }
        const d = drag.current;
        if (!d || !stage.current) return;
        const r = stage.current.getBoundingClientRect();
        let x = d.ox + (e.clientX - d.x) / r.width;
        let y = d.oy + (e.clientY - d.y) / r.height;
        if (Math.abs(x) < 0.01) x = 0;
        if (Math.abs(y) < 0.01) y = 0;
        // Start from the clip before the drag so a keyframe is added once, not on every move.
        const s = getState();
        const p = s.project;
        const from = d.before.clips.find((c) => c.id === d.id)!;
        const moved = setValueAt(setValueAt(from, 'x', s.playhead, x), 'y', s.playhead, y);
        setState({ project: { ...p, clips: p.clips.map((c) => (c.id === d.id ? moved : c)) } });
      }}
      onPointerUp={() => {
        const cd = camDrag.current;
        camDrag.current = null;
        if (cd) {
          if (cd.moved) cameraToolStep(cd.tool, cd.dx, cd.dy, true);
          return;
        }
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const now = getState().project;
        if (now === d.before) return;
        setState({ project: d.before });
        commit(() => now);
      }}
    >
      {visual.flatMap((t) =>
        drawn
          .filter((c) => c.trackId === t.id && near(c) && !c.disabled)
          .sort((a, b) => a.start - b.start)
          .map((c) => {
            const own = project.clips.find((x) => x.id === c.id)!;
            return (
              <VisualClip key={c.id} c={c} m={media(c)} project={project} selected={selection.includes(c.id)} sound={[own.start, clipEnd(own)]} z={zOf.get(c.id) ?? 0} />
            );
          }),
      )}
      {project.tracks
        .filter((t) => t.kind === 'audio')
        .flatMap((t) =>
          project.clips
            .filter((c) => c.trackId === t.id && near(c) && !c.disabled)
            .map((c) => {
              const m = media(c);
              return m ? <AudioClip key={c.id} c={c} m={m} muted={t.muted} /> : null;
            }),
        )}
    </div>
  );
}

/** Viewer zoom (DaVinci style): wheel zooms at the cursor, middle-drag (or drag on the empty area) pans. */
export interface View { z: number; x: number; y: number }
export const FIT: View = { z: 1, x: 0, y: 0 };
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 16;

/** Zoom by `k` keeping the point under the cursor (offset `cx, cy` from the viewer centre) still. */
export function zoomAt(v: View, k: number, cx: number, cy: number): View {
  const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.z * k));
  if (Math.abs(z - 1) < 0.03 && v.z !== 1) return FIT;
  const r = z / v.z;
  return { z, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r };
}

function useViewerZoom(wrap: React.RefObject<HTMLDivElement | null>, reset: unknown) {
  const [view, setView] = useState<View>(FIT);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  useEffect(() => setView(FIT), [reset]);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      const k = Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.0018);
      setView((v) => zoomAt(v, k, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wrap]);
  const handlers = {
    onPointerDownCapture: (e: React.PointerEvent) => {
      // Middle button anywhere, or left button on the empty area around the picture.
      const empty = e.button === 0 && e.target === e.currentTarget;
      if (e.button !== 1 && !empty) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      pan.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const p = pan.current;
      if (p) setView((v) => ({ ...v, x: p.vx + e.clientX - p.x, y: p.vy + e.clientY - p.y }));
    },
    onPointerUp: () => (pan.current = null),
    onPointerCancel: () => (pan.current = null),
    // Stops the browser's middle-button auto-scroll.
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    },
    onAuxClick: (e: React.MouseEvent) => e.preventDefault(),
    onDoubleClick: (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) setView(FIT);
    },
  };
  return { view, setView, handlers };
}

export function Preview({ vertical }: { vertical: boolean }) {
  usePlaybackClock();
  const stage = useRef<HTMLDivElement>(null);
  // 3D layers need the stage's size in screen px.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setState({ stageW: el.offsetWidth }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const wrap = useRef<HTMLDivElement>(null);
  const aspect = useStore((s) => s.project.aspect);
  const playing = useStore((s) => s.playing);
  const playhead = useStore(viewTime);
  const duration = useStore((s) => projectDuration(s.project));
  const fps = useStore((s) => s.project.fps);
  const axis = useStore((s) => s.settings.previewAxis);
  const [aw, ah] = aspect.split(':').map(Number);
  const pick = useStore((s) => s.page === 'color' && s.colorPick);
  const quality = useStore((s) => s.perf.quality);
  const { view, setView, handlers } = useViewerZoom(wrap, aspect);
  const zoomed = view.z !== 1 || view.x !== 0 || view.y !== 0;

  /** Color page picker: the colour under the click, from the selected clip's own picture. */
  const pickColor = (e: React.PointerEvent) => {
    const id = getState().selection[0];
    const layer = id ? stage.current?.querySelector<HTMLElement>(`[data-clip="${CSS.escape(id)}"]`) : null;
    const el = layer?.querySelector<HTMLVideoElement | HTMLImageElement>('video, img');
    if (!layer || !el) return;
    const r = layer.getBoundingClientRect();
    let fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return;
    if (layer.style.transform.includes('scaleX(-1)')) fx = 1 - fx;
    const rgb = pixelAt(el, fx, fy);
    if (rgb) window.dispatchEvent(new CustomEvent('tfs-color-pick', { detail: { clip: id, rgb } }));
  };

  return (
    <main className="preview" aria-label="Preview" style={{ gridArea: 'preview', borderLeft: vertical ? '1px solid var(--line)' : 0 }}>
      <div ref={wrap} className={`stage-wrap${zoomed ? ' zoomed' : ''}`} {...handlers}>
        <div
          ref={stage}
          className="stage"
          style={{
            aspectRatio: `${aw} / ${ah}`,
            height: aw <= ah ? '100%' : 'auto',
            width: aw <= ah ? 'auto' : '100%',
            transform: zoomed ? `translate(${view.x}px, ${view.y}px) scale(${view.z})` : undefined,
          }}
        >
          <Layers stage={stage} />
          {aspect === '9:16' && <div className="safe" title="Reels safe zone" />}
          {axis && (
            <>
              <div className="guide" style={{ left: '50%', top: 0, bottom: 0, width: 1 }} />
              <div className="guide" style={{ top: '50%', left: 0, right: 0, height: 1 }} />
            </>
          )}
          {duration === 0 && <div className="offline">Media import karo aur timeline pe daalo</div>}
          {pick && <div className="pick-overlay" title="Jis rang ko badalna hai us pe click karo" onPointerDown={pickColor} />}
        </div>
      </div>
      <div className="transport">
        <span className="time">{fmtTime(playhead, fps)} / {fmtTime(duration, fps)}</span>
        <button className="play" aria-label={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={togglePlay}>
          {playing ? <IconPause /> : <IconPlay />}
        </button>
        <div className="seg accent" role="group" aria-label="Aspect ratio">
          {(['9:16', '16:9', '1:1', '4:5'] as Aspect[]).map((a) => (
            <button key={a} aria-pressed={aspect === a} onClick={() => commit((p) => ({ ...p, aspect: a }))}>{a}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Preview quality" title="Preview quality: Half / Quarter laptop pe halka chalta hai (export pe asar nahi)">
          {(['full', 'half', 'quarter'] as const).map((q) => (
            <button key={q} aria-pressed={quality === q} onClick={() => setPerf({ quality: q })}>{q === 'full' ? 'Full' : q === 'half' ? 'Half' : 'Quarter'}</button>
          ))}
        </div>
        <button
          className={`btn small zoom-pill${zoomed ? ' on' : ''}`}
          title="Viewer zoom: mouse wheel = zoom, middle button (ya khaali jagah) drag = move, double click = Fit"
          onClick={() => setView(FIT)}
        >
          {zoomed ? `${Math.round(view.z * 100)}% · Fit` : 'Fit'}
        </button>
        <button className="btn small" onClick={() => seek(0)}>Start</button>
        <button
          className={`btn small${axis ? ' on' : ''}`}
          aria-pressed={axis}
          title="Preview mein centre lines"
          onClick={() => setState((st) => ({ settings: { ...st.settings, previewAxis: !st.settings.previewAxis } }))}
        >
          Guides
        </button>
      </div>
      {vertical && <Resizer size="previewW" axis="x" sign={-1} min={320} max={900} label="Resize preview width" style={{ left: -3 }} />}
    </main>
  );
}
