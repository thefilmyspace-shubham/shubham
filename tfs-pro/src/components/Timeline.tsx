import { memo, useEffect, useRef, useState } from 'react';
import { commit, endLive, getState, live, setState, useStore } from '../store';
import { Clip, MediaItem, Project, Track } from '../model/types';
import {
  clipDuration, clipEnd, kindFor, moveClip, projectDuration, snap, snapPoints, trimClip, withLinked,
} from '../model/timeline';
import { addMarker, addMediaItems, bladeCut, dropOnTimeline, removeMarker, removeSelected, seek, split } from '../actions';
import { useKeyHint } from './ShortcutsDialog';
import { importFiles } from '../lib/platform';
import { requestPeaks, requestStrip, thumbOf } from '../lib/media';
import { PEAKS_PER_SEC } from '../lib/platform';
import { keyTimes } from '../model/keyframes';
import { maxTransition, previousClip, TRANSITIONS } from '../model/transitions';
import { IconAxis, IconBlade, IconEye, IconLink, IconLock, IconMagnet, IconMarker, IconPointer, IconSnap, IconSpeaker, IconSplit, IconTrash } from './Icons';
import { Resizer } from './Resizer';

const HEAD = 132;
const HEIGHT: Record<string, number> = { main: 70, video: 52, text: 34, audio: 46 };
const heightOf = (t: Track) => (t.main ? HEIGHT.main : HEIGHT[t.kind]);

function tickStep(zoom: number): number {
  const steps = [1 / 30, 2 / 30, 5 / 30, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((s) => s * zoom >= 70) ?? 600;
}

function tickLabel(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const f = Math.round((t % 1) * 30);
  return f ? `${s}s+${f}f` : `${m}:${String(s).padStart(2, '0')}`;
}

type Drag =
  | { kind: 'move' | 'trim-l' | 'trim-r'; id: string; x0: number; y0: number; orig: Clip; before: Project; started: boolean }
  | { kind: 'scrub' };

export function Timeline() {
  const project = useStore((s) => s.project);
  const zoom = useStore((s) => s.zoom);
  const settings = useStore((s) => s.settings);
  const selection = useStore((s) => s.selection);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const tool = useStore((s) => s.tool);
  const hint = useKeyHint();
  /** Blade tool: where a click would cut, and over which track (null = not over a clip). */
  const [blade, setBlade] = useState<{ t: number; all: boolean } | null>(null);
  useEffect(() => {
    if (tool !== 'blade') setBlade(null);
  }, [tool]);
  const duration = projectDuration(project);
  const width = Math.max((duration + 30) * zoom, 1200);

  const timeAt = (clientX: number) => {
    const el = body.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - HEAD + el.scrollLeft) / getState().zoom);
  };

  // Pointer moves are handled on window so a clip can change track mid-drag.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const s = getState();
      if (d.kind === 'scrub') {
        seek(timeAt(e.clientX));
        return;
      }
      if (!d.started) {
        if (Math.abs(e.clientX - d.x0) < 3 && Math.abs(e.clientY - d.y0) < 3) return;
        d.started = true;
      }
      const dt = (e.clientX - d.x0) / s.zoom;
      const threshold = 8 / s.zoom;
      const ignore = withLinked(d.before, [d.id], s.settings);
      const pts = s.settings.snapping ? snapPoints(d.before, ignore, s.playhead) : [];
      if (d.kind === 'move') {
        const dur = clipDuration(d.orig);
        let start = Math.max(0, d.orig.start + dt);
        let line: number | null = null;
        const a = snap(start, pts, threshold);
        if (a !== start) {
          start = a;
          line = a;
        } else {
          const b = snap(start + dur, pts, threshold);
          if (b !== start + dur) {
            start = b - dur;
            line = b;
          }
        }
        // Which track is under the pointer? Only tracks of the same kind accept the clip.
        const lane = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-track]') as HTMLElement | null;
        const kind = kindFor(d.before, d.orig);
        const over = lane ? d.before.tracks.find((t) => t.id === lane.dataset.track) : undefined;
        const trackId = over && over.kind === kind ? over.id : d.orig.trackId;
        setSnapAt(line);
        live(moveClip(d.before, d.id, start, trackId, s.settings));
      } else {
        const edge = d.kind === 'trim-l' ? 'start' : 'end';
        let time = (edge === 'start' ? d.orig.start : clipEnd(d.orig)) + dt;
        const sn = snap(time, pts, threshold);
        setSnapAt(sn !== time ? sn : null);
        time = sn;
        live(trimClip(d.before, d.id, edge, time, s.settings));
      }
    };
    const onUp = () => {
      const d = drag.current;
      drag.current = null;
      setSnapAt(null);
      if (d && d.kind !== 'scrub' && d.started) endLive(d.before);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Keep the playhead in view while playing.
  const playing = useStore((s) => s.playing);
  const playhead = useStore((s) => s.playhead);
  useEffect(() => {
    const el = body.current;
    if (!el || !playing) return;
    const x = playhead * zoom;
    const visible = el.clientWidth - HEAD;
    if (x > el.scrollLeft + visible - 60 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60);
  }, [playhead, playing, zoom]);

  /** Blade position under the pointer: on a frame, and pulled onto the playhead when close. */
  const bladeTime = (clientX: number) => {
    const s = getState();
    let t = timeAt(clientX);
    if (Math.abs(t - s.playhead) * s.zoom < 8) t = s.playhead;
    return Math.round(t * s.project.fps) / s.project.fps;
  };

  const startClipDrag = (e: React.PointerEvent, c: Clip, kind: 'move' | 'trim-l' | 'trim-r') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const s = getState();
    if (s.tool === 'blade') {
      setState({ playing: false });
      bladeCut(c.id, bladeTime(e.clientX), e.shiftKey);
      return;
    }
    const track = s.project.tracks.find((t) => t.id === c.trackId);
    let sel = s.selection;
    if (e.shiftKey || e.ctrlKey || e.metaKey) sel = sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id];
    else if (!sel.includes(c.id) || sel.length > 1) sel = [c.id];
    setState({ selection: sel, playing: false, mediaSelection: [] });
    if (track?.locked) return;
    drag.current = { kind, id: c.id, x0: e.clientX, y0: e.clientY, orig: c, before: s.project, started: false };
  };

  // Browser preview: files dragged from the computer. (The desktop app gets file drops from Tauri.)
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.dataTransfer.files.length) return;
    const { clientX, clientY } = e;
    const items = await importFiles(Array.from(e.dataTransfer.files));
    addMediaItems(items);
    dropOnTimeline(items, clientX, clientY);
  };

  const toggles: [keyof typeof settings, string, React.ReactNode, string][] = [
    ['magnet', 'Magnet', <IconMagnet />, hint('Main track gap-free', 'toggleMagnet')],
    ['snapping', 'Snapping', <IconSnap />, hint('Edges chipakte hain', 'toggleSnap')],
    ['linkage', 'Linkage', <IconLink />, 'Linked video + audio saath chalte hain'],
    ['previewAxis', 'Preview axis', <IconAxis />, 'Preview mein centre lines'],
  ];

  return (
    <section className="timeline" aria-label="Timeline" style={{ gridArea: 'tl' }}>
      <Resizer size="tlH" axis="y" sign={-1} min={150} max={600} label="Resize timeline height" style={{ top: -3 }} />
      <div className="tl-toolbar">
        <div className="seg" role="group" aria-label="Tool">
          <button aria-pressed={tool === 'select'} title={hint('Select: clip chuno, khiskao, trim karo', 'toolSelect')} onClick={() => setState({ tool: 'select' })}>
            <span className="inline"><IconPointer /> Select</span>
          </button>
          <button aria-pressed={tool === 'blade'} title={hint('Blade: clip pe click = wahan cut, Shift+click = saare tracks', 'toolBlade')} onClick={() => setState({ tool: tool === 'blade' ? 'select' : 'blade' })}>
            <span className="inline"><IconBlade /> Blade</span>
          </button>
        </div>
        <button className="btn small" onClick={split} title={hint('Playhead pe cut', 'split')}><span className="inline"><IconSplit /> Split</span></button>
        <button className="btn small" onClick={removeSelected} disabled={!selection.length} title={hint('Delete', 'delete')}><span className="inline"><IconTrash /> Delete</span></button>
        <button className="btn small" onClick={addMarker} title={hint('Marker', 'marker')}><span className="inline"><IconMarker /> Marker</span></button>
        <button className="btn small" disabled title="Phase 2">Auto Beats</button>
        <button className="btn small" disabled title="Phase 2">Auto Captions</button>
        <span className="sep" />
        {toggles.map(([key, label, icon, tip]) => (
          <button
            key={key}
            className={`btn small${settings[key] ? ' on' : ''}`}
            aria-pressed={settings[key]}
            title={tip}
            onClick={() => setState({ settings: { ...settings, [key]: !settings[key] } })}
          >
            <span className="inline">{icon} {label}</span>
          </button>
        ))}
        <span className="spacer" />
        <label className="inline" style={{ color: 'var(--muted)' }}>
          Zoom
          <input type="range" min={0} max={100} style={{ width: 120 }} aria-label="Timeline zoom"
            value={Math.round((Math.log(zoom / 4) / Math.log(150)) * 100)}
            onChange={(e) => setState({ zoom: 4 * Math.pow(150, Number(e.target.value) / 100) })}
          />
        </label>
      </div>
      <div
        ref={body}
        className={`tl-body${tool === 'blade' ? ' blade' : ''}`}
        onPointerMove={(e) => {
          if (tool !== 'blade') return;
          const onClip = (e.target as HTMLElement).closest('.clip');
          setBlade(onClip ? { t: bladeTime(e.clientX), all: e.shiftKey } : null);
        }}
        onPointerLeave={() => setBlade(null)}
        onWheel={(e) => {
          if (!(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          const el = body.current!;
          const t = timeAt(e.clientX);
          const z = Math.max(4, Math.min(600, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
          setState({ zoom: z });
          requestAnimationFrame(() => (el.scrollLeft = Math.max(0, t * z - (e.clientX - el.getBoundingClientRect().left - HEAD))));
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => void onDrop(e)}
      >
        <div className="tl-inner" style={{ width: width + HEAD }}>
          <div className="tl-ruler">
            <div className="tl-corner" />
            <div
              className="tl-ticks"
              onPointerDown={(e) => {
                setState({ playing: false });
                drag.current = { kind: 'scrub' };
                seek(timeAt(e.clientX));
              }}
            >
              <Ticks zoom={zoom} width={width} />
              {project.markers.map((m) => (
                <button
                  key={m.id}
                  className="marker"
                  style={{ left: m.time * zoom, background: m.color }}
                  aria-label={`Marker at ${m.time.toFixed(2)}s (right-click to remove)`}
                  title="Click: jump · Right-click: hatao"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => seek(m.time)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    removeMarker(m.id);
                  }}
                />
              ))}
            </div>
          </div>
          {project.tracks.map((t) => (
            <TrackRow
              key={t.id}
              track={t}
              project={project}
              zoom={zoom}
              selection={selection}
              onClipDown={startClipDrag}
              onLaneDown={(e) => {
                setState({ selection: [], playing: false });
                drag.current = { kind: 'scrub' };
                seek(timeAt(e.clientX));
              }}
            />
          ))}
          <Playhead zoom={zoom} />
          {snapAt !== null && <div className="snap-line" style={{ left: HEAD + snapAt * zoom }} />}
          {blade && <div className={`blade-line${blade.all ? ' all' : ''}`} style={{ left: HEAD + blade.t * zoom }} />}
        </div>
      </div>
    </section>
  );
}

function Ticks({ zoom, width }: { zoom: number; width: number }) {
  const step = tickStep(zoom);
  const out: React.ReactNode[] = [];
  const count = Math.ceil(width / zoom / step);
  for (let i = 0; i <= count; i++) {
    const t = i * step;
    out.push(<div key={i} className="tick" style={{ left: t * zoom }}>{tickLabel(t)}</div>);
    out.push(<div key={`m${i}`} className="tick minor" style={{ left: (t + step / 2) * zoom }} />);
  }
  return <>{out}</>;
}

function Playhead({ zoom }: { zoom: number }) {
  const t = useStore((s) => s.playhead);
  return <div className="playhead" style={{ left: HEAD + t * zoom }} />;
}

const TrackRow = memo(function TrackRow({ track, project, zoom, selection, onClipDown, onLaneDown }: {
  track: Track;
  project: Project;
  zoom: number;
  selection: string[];
  onClipDown: (e: React.PointerEvent, c: Clip, kind: 'move' | 'trim-l' | 'trim-r') => void;
  onLaneDown: (e: React.PointerEvent) => void;
}) {
  const clips = project.clips.filter((c) => c.trackId === track.id);
  const flip = (key: 'locked' | 'hidden' | 'muted') =>
    commit((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === track.id ? { ...t, [key]: !t[key] } : t)) }));
  return (
    <div className={`track${track.main ? ' main' : ''}${track.locked ? ' locked' : ''}`} style={{ height: heightOf(track) }}>
      <div className="track-head">
        <span className="name" title={track.name}>{track.main ? 'Main' : track.name}</span>
        <button aria-pressed={track.locked} aria-label={`${track.locked ? 'Unlock' : 'Lock'} ${track.name}`} title="Lock" onClick={() => flip('locked')}><IconLock open={!track.locked} /></button>
        {track.kind !== 'audio' && (
          <button aria-pressed={track.hidden} aria-label={`${track.hidden ? 'Show' : 'Hide'} ${track.name}`} title="Hide" onClick={() => flip('hidden')}><IconEye off={track.hidden} /></button>
        )}
        {track.kind !== 'text' && (
          <button aria-pressed={track.muted} aria-label={`${track.muted ? 'Unmute' : 'Mute'} ${track.name}`} title="Mute" onClick={() => flip('muted')}><IconSpeaker off={track.muted} /></button>
        )}
      </div>
      <div
        className="track-lane"
        data-track={track.id}
        onPointerDown={(e) => e.button === 0 && onLaneDown(e)}
      >
        {clips.map((c) => (
          <ClipView
            key={c.id}
            c={c}
            media={project.media.find((m) => m.id === c.mediaId)}
            zoom={zoom}
            selected={selection.includes(c.id)}
            onDown={onClipDown}
          />
        ))}
        {clips
          .filter((c) => c.transition)
          .map((c) => {
            const d = Math.min(c.transition!.duration, maxTransition(project, c));
            const linked = !!previousClip(project, c);
            const left = (linked ? c.start - d / 2 : c.start) * zoom;
            const name = TRANSITIONS.find((t) => t.type === c.transition!.type)?.name ?? '';
            return (
              <div key={`tr-${c.id}`}>
                <div className="tr-span" style={{ left, width: d * zoom }} />
                <button
                  className={`tr-mark${selection.includes(c.id) ? ' selected' : ''}`}
                  style={{ left: c.start * zoom }}
                  title={`${name} · ${d.toFixed(2)}s (click = settings)`}
                  aria-label={`Transition ${name}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setState({ selection: [c.id], transitionFocus: Date.now() });
                  }}
                >
                  ⋈
                </button>
              </div>
            );
          })}
      </div>
    </div>
  );
});

function ClipView({ c, media, zoom, selected, onDown }: {
  c: Clip;
  media: MediaItem | undefined;
  zoom: number;
  selected: boolean;
  onDown: (e: React.PointerEvent, c: Clip, kind: 'move' | 'trim-l' | 'trim-r') => void;
}) {
  const kind = c.text ? 'text' : media?.kind ?? 'video';
  const label = c.text ? c.text.text : media?.name ?? 'Missing media';
  const cache = useStore((s) => (media ? s.mediaCache[media.id] : undefined));
  const thumb = media ? thumbOf(media, cache) : undefined;
  useEffect(() => {
    if (!media) return;
    if (kind === 'audio') requestPeaks(media);
    else requestStrip(media);
  }, [media, kind]);
  const strip = kind === 'video' ? cache?.strip : undefined;
  // The strip covers the whole source file; slide it so the clip shows its own part.
  const picture: React.CSSProperties = strip && media
    ? {
        backgroundImage: `url(${strip.url})`,
        backgroundSize: `${(media.duration / c.speed) * zoom}px 100%`,
        backgroundPosition: `${(-c.in / c.speed) * zoom}px 0`,
        backgroundRepeat: 'no-repeat',
      }
    : { backgroundImage: thumb && kind !== 'audio' ? `url(${thumb})` : undefined };
  return (
    <div
      className={`clip ${kind}${selected ? ' selected' : ''}${cache?.offline ? ' offline' : ''}`}
      style={{
        left: c.start * zoom,
        width: Math.max(4, clipDuration(c) * zoom),
        ...picture,
        opacity: c.volume === 0 && kind === 'audio' ? 0.5 : 1,
      }}
      onPointerDown={(e) => onDown(e, c, 'move')}
      title={label}
    >
      {kind === 'audio' && (cache?.peaks ? <Waveform peaks={cache.peaks} c={c} zoom={zoom} /> : <div className="wave" />)}
      {cache?.offline && <span className="offline-tag">Offline</span>}
      {c.speed !== 1 && <span className="speed">{c.speed.toFixed(2)}×</span>}
      <span className="label">{c.linkId && <IconLink />} {label}</span>
      {c.keyframes && (
        <div className="kfs">
          {keyTimes(c).map((T) => (
            <span
              key={T}
              className="kf-mark"
              style={{ left: (T - c.start) * zoom }}
              title={`Keyframe ${T.toFixed(2)}s`}
              onPointerDown={(e) => {
                e.stopPropagation();
                seek(T);
              }}
            />
          ))}
        </div>
      )}
      <div className="handle l" onPointerDown={(e) => onDown(e, c, 'trim-l')} />
      <div className="handle r" onPointerDown={(e) => onDown(e, c, 'trim-r')} />
    </div>
  );
}

/** Waveform of the part of the source this clip plays, drawn at the clip's on-screen width. */
function Waveform({ peaks, c, zoom }: { peaks: Uint8Array; c: Clip; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Canvas pixels are capped; very long clips are drawn smaller and stretched.
  const width = Math.max(1, Math.min(8000, Math.round(clipDuration(c) * zoom)));
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const h = cv.height;
    ctx.clearRect(0, 0, width, h);
    ctx.fillStyle = '#6fd39b';
    const secPerPx = clipDuration(c) / width;
    const gain = Math.min(2, c.volume);
    for (let x = 0; x < width; x++) {
      const a = Math.floor((c.in + x * secPerPx * c.speed) * PEAKS_PER_SEC);
      const b = Math.max(a + 1, Math.floor((c.in + (x + 1) * secPerPx * c.speed) * PEAKS_PER_SEC));
      let peak = 0;
      for (let i = a; i < b && i < peaks.length; i++) peak = Math.max(peak, peaks[i]);
      // dB scale (-48 dB = empty, 0 dB = full) so quiet speech still shows.
      const amp = Math.min(1, (peak / 255) * gain);
      const level = amp > 0 ? Math.max(0, 1 + (20 * Math.log10(amp)) / 48) : 0;
      const bar = Math.max(1, level * h);
      ctx.fillRect(x, h - bar, 1, bar);
    }
  }, [peaks, c.in, c.speed, c.volume, c.out, width, c]);
  return <canvas ref={ref} className="waveform" width={width} height={48} aria-hidden />;
}
