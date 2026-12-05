import { memo, useEffect, useRef, useState } from 'react';
import { commit, endLive, getState, live, setState, useStore } from '../store';
import { Clip, MediaItem, Project, Track } from '../model/types';
import {
  clipDuration, clipEnd, kindFor, moveClip, projectDuration, snap, snapPoints, trimClip, withLinked,
} from '../model/timeline';
import { addMarker, addMediaItems, dropOnTimeline, removeMarker, removeSelected, seek, split } from '../actions';
import { importFiles } from '../lib/platform';
import { thumbOf } from '../lib/media';
import { keyTimes } from '../model/keyframes';
import { IconAxis, IconEye, IconLink, IconLock, IconMagnet, IconMarker, IconSnap, IconSpeaker, IconSplit, IconTrash } from './Icons';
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

  const startClipDrag = (e: React.PointerEvent, c: Clip, kind: 'move' | 'trim-l' | 'trim-r') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const s = getState();
    const track = s.project.tracks.find((t) => t.id === c.trackId);
    let sel = s.selection;
    if (e.shiftKey || e.ctrlKey || e.metaKey) sel = sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id];
    else if (!sel.includes(c.id) || sel.length > 1) sel = [c.id];
    setState({ selection: sel, playing: false });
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
    ['magnet', 'Magnet', <IconMagnet />, 'Main track gap-free (Ctrl+Shift+M)'],
    ['snapping', 'Snapping', <IconSnap />, 'Edges chipakte hain (N)'],
    ['linkage', 'Linkage', <IconLink />, 'Linked video + audio saath chalte hain'],
    ['previewAxis', 'Preview axis', <IconAxis />, 'Preview mein centre lines'],
  ];

  return (
    <section className="timeline" aria-label="Timeline" style={{ gridArea: 'tl' }}>
      <Resizer size="tlH" axis="y" sign={-1} min={150} max={600} label="Resize timeline height" style={{ top: -3 }} />
      <div className="tl-toolbar">
        <button className="btn small" onClick={split} title="Split (Ctrl+B)"><span className="inline"><IconSplit /> Split</span></button>
        <button className="btn small" onClick={removeSelected} disabled={!selection.length} title="Delete (Del)"><span className="inline"><IconTrash /> Delete</span></button>
        <button className="btn small" onClick={addMarker} title="Marker (M)"><span className="inline"><IconMarker /> Marker</span></button>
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
        className="tl-body"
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
  return (
    <div
      className={`clip ${kind}${selected ? ' selected' : ''}`}
      style={{
        left: c.start * zoom,
        width: Math.max(4, clipDuration(c) * zoom),
        backgroundImage: thumb && kind !== 'audio' ? `url(${thumb})` : undefined,
        opacity: c.volume === 0 && kind === 'audio' ? 0.5 : 1,
      }}
      onPointerDown={(e) => onDown(e, c, 'move')}
      title={label}
    >
      {kind === 'audio' && <div className="wave" />}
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
