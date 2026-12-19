import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { srcAt, timeAt } from '../model/speedcurve';
import { commit, endLive, getState, live, redo, setState, undo, useStore } from '../store';
import { Beats, Clip, MediaItem, Project, Track } from '../model/types';
import { beatKinds } from '../model/beats';
import {
  clipDuration, clipEnd, kindFor, moveClip, projectDuration, snap, snapPoints, trimClip, withLinked,
} from '../model/timeline';
import {
  addMarker, addMediaItems, autoBeats, toggleGuide, autoDuck, bladeCut, copy, copyAttributes, detachAudio, dropOnTimeline, freezeFrame,
  hasAttributes, mirror, paste, pasteAttributes, removeDuck, removeMarker, removeSelected, rotate90, run, seek, setLinked,
  split, toggleClipsOn, trimSide, zoomFit,
} from '../actions';
import { useKeyHint } from './ShortcutsDialog';
import { importFiles } from '../lib/platform';
import { requestPeaks, requestStrip, thumbOf } from '../lib/media';
import { PEAKS_PER_SEC } from '../lib/platform';
import { Action } from '../lib/keymap';
import { keyTimes } from '../model/keyframes';
import { maxTransition, previousClip, TRANSITIONS } from '../model/transitions';
import {
  IconBeats, IconBlade, IconCamera, IconCaptions, IconDeleteLeft, IconDeleteRight, IconEye, IconFit, IconFreeze, IconLink, IconLock,
  IconMagnet, IconMarker, IconMirror, IconPointer, IconRedo, IconRotate, IconSkim, IconSnap, IconSpeaker, IconSplit,
  IconTrash, IconUndo, IconZoomIn, IconZoomOut,
} from './Icons';
import { Resizer } from './Resizer';

const HEAD = 132;
const HEIGHT: Record<string, number> = { main: 70, video: 52, text: 34, audio: 46 };
const heightOf = (t: Track) => (t.main ? HEIGHT.main : HEIGHT[t.kind]);
const MIN_ZOOM = 4;
const MAX_ZOOM = 600;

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
  | { kind: 'scrub' }
  /** Box select on empty timeline: a plain click seeks instead. */
  | { kind: 'box'; x0: number; y0: number; t: number; add: boolean; base: string[]; started: boolean };

type Menu = { x: number; y: number; clipId?: string; t: number };

/** Selection box in screen coordinates. */
type Box = { x0: number; y0: number; x1: number; y1: number };

const sliderOf = (zoom: number) => Math.round((Math.log(zoom / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)) * 100);
const zoomOf = (v: number) => MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, v / 100);

/** Zoom while keeping the time under `anchorX` (screen x) where it is. */
function zoomAround(z: number, anchorX?: number) {
  const el = document.querySelector('.tl-body') as HTMLElement | null;
  const s = getState();
  const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  if (!el) return setState({ zoom: next });
  const r = el.getBoundingClientRect();
  // Default anchor: the playhead if it is on screen, else the left edge.
  const px = s.playhead * s.zoom - el.scrollLeft;
  const offset = anchorX !== undefined ? anchorX - r.left - HEAD : px >= 0 && px <= r.width - HEAD ? px : 0;
  const t = (el.scrollLeft + offset) / s.zoom;
  setState({ zoom: next });
  requestAnimationFrame(() => (el.scrollLeft = Math.max(0, t * next - offset)));
}

export function Timeline() {
  const project = useStore((s) => s.project);
  const zoom = useStore((s) => s.zoom);
  const settings = useStore((s) => s.settings);
  const selection = useStore((s) => s.selection);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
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
        if (Math.abs(e.clientX - d.x0) < 4 && Math.abs(e.clientY - d.y0) < 4) return;
        d.started = true;
      }
      if (d.kind === 'box') {
        const b = { x0: d.x0, y0: d.y0, x1: e.clientX, y1: e.clientY };
        setBox(b);
        const [l, r] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)];
        const [t, bt] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
        const hit: string[] = [];
        document.querySelectorAll<HTMLElement>('.tl-body .clip[data-clip]').forEach((el) => {
          const q = el.getBoundingClientRect();
          if (q.right > l && q.left < r && q.bottom > t && q.top < bt) hit.push(el.dataset.clip!);
        });
        const sel = d.add ? [...new Set([...d.base, ...hit])] : hit;
        setState({ selection: withLinked(s.project, sel, s.settings) });
        return;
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
      setBox(null);
      if (d?.kind === 'box' && !d.started) {
        // A plain click on empty timeline: deselect and move the playhead there.
        if (!d.add) setState({ selection: [] });
        seek(d.t);
      }
      if (d && (d.kind === 'move' || d.kind === 'trim-l' || d.kind === 'trim-r') && d.started) endLive(d.before);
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

  // Wheel: plain = up/down, Ctrl = zoom at the pointer, Shift or Alt = left/right (like CapCut).
  // Added by hand so preventDefault works (React wheel listeners are passive).
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAround(getState().zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX);
      } else if (e.shiftKey || e.altKey) {
        e.preventDefault();
        el.scrollLeft += e.deltaY || e.deltaX;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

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
    setMenu(null);
    const s = getState();
    if (s.tool === 'blade') {
      setState({ playing: false });
      bladeCut(c.id, bladeTime(e.clientX), e.shiftKey);
      return;
    }
    const track = s.project.tracks.find((t) => t.id === c.trackId);
    let sel = s.selection;
    // Alt-click picks one half of a linked video + audio pair.
    if (e.altKey) sel = [c.id];
    else if (e.shiftKey || e.ctrlKey || e.metaKey) sel = sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id];
    else if (!sel.includes(c.id) || sel.length > 1) sel = [c.id];
    setState({ selection: sel, playing: false, mediaSelection: [], skim: null });
    if (track?.locked) return;
    drag.current = { kind, id: c.id, x0: e.clientX, y0: e.clientY, orig: c, before: s.project, started: false };
  };

  const openMenu = (e: React.MouseEvent, c?: Clip) => {
    e.preventDefault();
    e.stopPropagation();
    if (c && !getState().selection.includes(c.id)) setState({ selection: [c.id], mediaSelection: [] });
    setState({ playing: false });
    setMenu({ x: e.clientX, y: e.clientY, clipId: c?.id, t: timeAt(e.clientX) });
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

  const toggles: [keyof typeof settings, React.ReactNode, string][] = [
    ['magnet', <IconMagnet />, hint('Magnet: main track mein gap nahi rehta', 'toggleMagnet')],
    ['snapping', <IconSnap />, hint('Snapping: edges, playhead, markers aur beats pe chipakti hain', 'toggleSnap')],
    ['linkage', <IconLink />, hint('Linkage: linked video + audio saath chalte hain', 'toggleLinkage')],
    ['skimming', <IconSkim />, hint('Preview axis: mouse timeline pe ghumao to preview wahi frame dikhaye', 'toggleSkim')],
  ];
  const hasSel = selection.length > 0;
  const tb = (label: string, icon: React.ReactNode, onClick: () => void, opts: { disabled?: boolean; text?: string } = {}) => (
    <button className="tb" title={label} aria-label={label.replace(/ \(.*\)$/, '')} disabled={opts.disabled} onClick={onClick}>
      {icon}
      {opts.text && <span>{opts.text}</span>}
    </button>
  );
  const cameraOpen = useStore((s) => s.cameraOpen);
  const beatsOn = project.clips.some((c) => project.media.find((m) => m.id === c.mediaId)?.beats);

  return (
    <section className="timeline" aria-label="Timeline" style={{ gridArea: 'tl' }}>
      <Resizer size="tlH" axis="y" sign={-1} min={150} max={600} label="Resize timeline height" style={{ top: -3 }} />
      <div className="tl-toolbar" role="toolbar" aria-label="Timeline tools">
        <div className="seg icons" role="group" aria-label="Tool">
          <button aria-pressed={tool === 'select'} aria-label="Select" title={hint('Select: clip chuno, khiskao, trim karo', 'toolSelect')} onClick={() => setState({ tool: 'select' })}>
            <IconPointer />
          </button>
          <button aria-pressed={tool === 'blade'} aria-label="Blade" title={hint('Split mode (blade): clip pe click = wahan cut, Shift+click = saare tracks', 'toolBlade')} onClick={() => setState({ tool: tool === 'blade' ? 'select' : 'blade' })}>
            <IconBlade />
          </button>
        </div>
        <span className="sep" />
        {tb(hint('Undo', 'undo'), <IconUndo />, undo, { disabled: !canUndo })}
        {tb(hint('Redo', 'redo'), <IconRedo />, redo, { disabled: !canRedo })}
        <span className="sep" />
        {tb(hint('Split: playhead pe cut', 'split'), <IconSplit />, split)}
        {tb(hint('Delete left: playhead se pehle ka hissa hatao', 'deleteLeft'), <IconDeleteLeft />, () => trimSide('left'))}
        {tb(hint('Delete right: playhead ke baad ka hissa hatao', 'deleteRight'), <IconDeleteRight />, () => trimSide('right'))}
        {tb(hint('Delete', 'delete'), <IconTrash />, removeSelected, { disabled: !hasSel })}
        <span className="sep" />
        {tb(hint('Freeze: playhead wala frame 3 sec ruk jaaye', 'freeze'), <IconFreeze />, freezeFrame)}
        {tb(hint('Mirror: ulta (left-right) karo', 'mirror'), <IconMirror />, mirror)}
        {tb(hint('Rotate 90°', 'rotate'), <IconRotate />, rotate90)}
        {tb(hint('Marker', 'marker'), <IconMarker />, addMarker)}
        <span className="sep" />
        <button className={`btn small${beatsOn ? ' on' : ''}`} title={hint('Auto Beats: music ki beat pe nishaan, clips beat pe chipakti hain. Dobara dabao = hatao', 'autoBeats')} onClick={() => void autoBeats()}>
          <span className="inline"><IconBeats /> Beats</span>
        </button>
        <button className={`btn small${cameraOpen ? ' on' : ''}`} title="Camera (After Effects jaisa): saari 3D layers ka ek common camera, keyframes ke saath" onClick={() => setState({ cameraOpen: true, selection: [] })}>
          <span className="inline"><IconCamera /> Camera</span>
        </button>
        <button className="tb" aria-label="Auto Captions" title="Auto Captions: Text tab mein khulta hai" onClick={() => setState({ tab: 'text' })}>
          <IconCaptions />
        </button>
        <span className="spacer" />
        {toggles.map(([key, icon, tip]) => (
          <button
            key={key}
            className={`tb toggle${settings[key] ? ' on' : ''}`}
            aria-pressed={settings[key]}
            aria-label={tip.split(':')[0]}
            title={tip}
            onClick={() => setState({ settings: { ...settings, [key]: !settings[key] }, ...(key === 'skimming' ? { skim: null } : {}) })}
          >
            {icon}
          </button>
        ))}
        <span className="sep" />
        {tb(hint('Zoom out', 'zoomOut'), <IconZoomOut />, () => zoomAround(zoom / 1.25))}
        <input type="range" min={0} max={100} className="zoom-slider" aria-label="Timeline zoom" title="Zoom (Ctrl + scroll)"
          value={sliderOf(zoom)}
          onChange={(e) => zoomAround(zoomOf(Number(e.target.value)))}
        />
        {tb(hint('Zoom in', 'zoomIn'), <IconZoomIn />, () => zoomAround(zoom * 1.25))}
        {tb(hint('Zoom to fit: poora project dikhao', 'zoomFit'), <IconFit />, zoomFit)}
      </div>
      <div
        ref={body}
        className={`tl-body${tool === 'blade' ? ' blade' : ''}`}
        onPointerMove={(e) => {
          if (tool === 'blade') {
            const onClip = (e.target as HTMLElement).closest('.clip');
            setBlade(onClip ? { t: bladeTime(e.clientX), all: e.shiftKey } : null);
          }
          const s = getState();
          if (!s.settings.skimming || s.playing || drag.current) return;
          const r = body.current!.getBoundingClientRect();
          const inHead = e.clientX - r.left < HEAD || !!(e.target as HTMLElement).closest('.track-head, .tl-corner');
          setState({ skim: inHead ? null : timeAt(e.clientX) });
        }}
        onPointerLeave={() => {
          setBlade(null);
          if (getState().skim !== null) setState({ skim: null });
        }}
        onContextMenu={(e) => openMenu(e)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => void onDrop(e)}
      >
        <div className="tl-inner" style={{ width: width + HEAD }}>
          <div className="tl-ruler">
            <div className="tl-corner" />
            <div
              className="tl-ticks"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                setState({ playing: false, skim: null });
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
                    e.stopPropagation();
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
              onClipMenu={openMenu}
              onLaneDown={(e) => {
                setMenu(null);
                const s = getState();
                setState({ playing: false, skim: null });
                const add = e.shiftKey || e.ctrlKey || e.metaKey;
                drag.current = { kind: 'box', x0: e.clientX, y0: e.clientY, t: timeAt(e.clientX), add, base: s.selection, started: false };
              }}
            />
          ))}
          <Playhead zoom={zoom} />
          <SkimLine zoom={zoom} />
          {snapAt !== null && <div className="snap-line" style={{ left: HEAD + snapAt * zoom }} />}
          {blade && <div className={`blade-line${blade.all ? ' all' : ''}`} style={{ left: HEAD + blade.t * zoom }} />}
        </div>
      </div>
      {box && (
        <div
          className="tl-box"
          style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
        />
      )}
      {menu && <ClipMenu menu={menu} onClose={() => setMenu(null)} />}
    </section>
  );
}

/** Right-click menu, like CapCut's: on a clip, or on empty timeline. */
function ClipMenu({ menu, onClose }: { menu: Menu; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const hint = useKeyHint();
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  // Keep the menu on screen.
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ left: Math.min(menu.x, window.innerWidth - r.width - 6), top: Math.max(6, Math.min(menu.y, window.innerHeight - r.height - 6)) });
    ref.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [menu]);

  const c = menu.clipId ? project.clips.find((x) => x.id === menu.clipId) : undefined;
  const m = c && project.media.find((x) => x.id === c.mediaId);
  const keyOf = (a: Action) => {
    const h = hint('', a);
    return h ? h.replace(/^ \(|\)$/g, '') : '';
  };
  type Item = { label: string; act: () => void; action?: Action; disabled?: boolean; danger?: boolean } | 'sep';
  const items: Item[] = [];
  const add = (label: string, act: () => void, action?: Action, disabled?: boolean, danger?: boolean) => items.push({ label, act, action, disabled, danger });

  if (c) {
    const linked = selection.some((id) => project.clips.find((x) => x.id === id)?.linkId);
    const isPicture = !!c.text || m?.kind === 'video' || m?.kind === 'image';
    const sound = m && (m.kind === 'audio' || (m.kind === 'video' && m.hasAudio)) && c.volume > 0 && c.freeze === undefined;
    add('Copy', copy, 'copy');
    add('Cut', () => run('cut'), 'cut');
    add('Paste', paste, 'paste');
    add('Delete', removeSelected, 'delete', false, true);
    items.push('sep');
    add('Split', split, 'split');
    if (m?.kind === 'video' && c.freeze === undefined) add('Freeze frame', freezeFrame, 'freeze');
    if (isPicture) {
      add('Mirror', mirror, 'mirror');
      add('Rotate 90°', rotate90, 'rotate');
    }
    add(c.disabled ? 'Clip on karo' : 'Clip off karo (chhupao)', toggleClipsOn, 'toggleClip');
    items.push('sep');
    if (m?.kind === 'video' && m.hasAudio && c.volume > 0 && c.freeze === undefined) add('Audio alag karo', () => detachAudio(c.id), 'detachAudio');
    if (linked) add('Unlink', () => setLinked(false));
    else if (selection.length > 1) add('Link (saath chalein)', () => setLinked(true));
    add('Copy attributes', () => copyAttributes(c.id));
    add(`Paste attributes${selection.length > 1 ? ` (${selection.length} clips)` : ''}`, pasteAttributes, undefined, !hasAttributes());
    if (sound) {
      items.push('sep');
      add(m?.beats ? 'Auto Beats hatao' : 'Auto Beats (beat pe nishaan)', () => void autoBeats(c.id), 'autoBeats');
      if (m?.kind === 'audio') {
        add('Auto ducking: awaaz pe music dheema', () => void autoDuck(c.id));
        if (c.keyframes?.volume) add('Ducking / volume keyframes hatao', () => removeDuck(c.id));
      }
    }
  } else {
    add('Paste', paste, 'paste');
    add('Yahan marker', () => {
      seek(menu.t);
      addMarker();
    }, 'marker');
    add('Sab select karo', () => run('selectAll'), 'selectAll');
    add('Zoom to fit', zoomFit, 'zoomFit');
  }
  while (items[items.length - 1] === 'sep') items.pop();

  return (
    <div ref={ref} className="ctx-menu" role="menu" aria-label={c ? 'Clip menu' : 'Timeline menu'} style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it === 'sep' ? (
          <hr key={i} />
        ) : (
          <button
            key={it.label}
            role="menuitem"
            className={it.danger ? 'danger' : undefined}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.act();
            }}
          >
            <span>{it.label}</span>
            {it.action && <kbd>{keyOf(it.action)}</kbd>}
          </button>
        ),
      )}
    </div>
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

/** Preview axis (skimming): where the mouse is; the preview shows that frame. */
function SkimLine({ zoom }: { zoom: number }) {
  const t = useStore((s) => (s.playing ? null : s.skim));
  if (t === null) return null;
  return <div className="skim-line" style={{ left: HEAD + t * zoom }} />;
}

const TrackRow = memo(function TrackRow({ track, project, zoom, selection, onClipDown, onClipMenu, onLaneDown }: {
  track: Track;
  project: Project;
  zoom: number;
  selection: string[];
  onClipDown: (e: React.PointerEvent, c: Clip, kind: 'move' | 'trim-l' | 'trim-r') => void;
  onClipMenu: (e: React.MouseEvent, c: Clip) => void;
  onLaneDown: (e: React.PointerEvent) => void;
}) {
  const clips = project.clips.filter((c) => c.trackId === track.id);
  const flip = (key: 'locked' | 'hidden' | 'muted') =>
    commit((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === track.id ? { ...t, [key]: !t[key] } : t)) }));
  return (
    <div className={`track${track.main ? ' main' : ''}${track.locked ? ' locked' : ''}${track.guide ? ' guide' : ''}`} style={{ height: heightOf(track) }}>
      <div className="track-head">
        <span className="name" title={track.guide ? `${track.name}: Guide Track, export mein nahi jayega` : track.name}>{track.main ? 'Main' : track.name}</span>
        {!track.main && track.kind !== 'text' && !track.captions && (clips.length > 0 || track.guide) && (
          <button className="guide-btn" aria-pressed={!!track.guide} aria-label={`${track.guide ? 'Guide off' : 'Guide Track banao'}: ${track.name}`} title="Guide Track: preview mein chalega, export mein nahi" onClick={() => toggleGuide(track.id)}>G</button>
        )}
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
            onMenu={onClipMenu}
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

function ClipView({ c, media, zoom, selected, onDown, onMenu }: {
  c: Clip;
  media: MediaItem | undefined;
  zoom: number;
  selected: boolean;
  onDown: (e: React.PointerEvent, c: Clip, kind: 'move' | 'trim-l' | 'trim-r') => void;
  onMenu: (e: React.MouseEvent, c: Clip) => void;
}) {
  const kind = c.text ? 'text' : media?.kind ?? 'video';
  const label = c.text ? c.text.text : media?.name ?? 'Missing media';
  const cache = useStore((s) => (media ? s.mediaCache[media.id] : undefined));
  const thumb = media ? thumbOf(media, cache) : undefined;
  useEffect(() => {
    if (!media) return;
    if (kind === 'audio') requestPeaks(media);
    else {
      requestStrip(media);
      // Video with sound shows its waveform along the bottom, like CapCut.
      if (kind === 'video') requestPeaks(media);
    }
  }, [media, kind]);
  const frozen = c.freeze !== undefined;
  const strip = kind === 'video' && !frozen ? cache?.strip : undefined;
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
      className={`clip ${kind}${selected ? ' selected' : ''}${cache?.offline ? ' offline' : ''}${c.disabled ? ' off' : ''}${frozen ? ' frozen' : ''}`}
      data-clip={c.id}
      style={{
        left: c.start * zoom,
        width: Math.max(4, clipDuration(c) * zoom),
        ...picture,
        opacity: c.volume === 0 && kind === 'audio' ? 0.5 : 1,
      }}
      onPointerDown={(e) => onDown(e, c, 'move')}
      onContextMenu={(e) => onMenu(e, c)}
      title={c.disabled ? `${label} (off)` : label}
    >
      {kind === 'audio' && (cache?.peaks ? <Waveform peaks={cache.peaks} c={c} zoom={zoom} /> : <div className="wave" />)}
      {kind === 'video' && !frozen && c.volume > 0 && cache?.peaks && <Waveform peaks={cache.peaks} c={c} zoom={zoom} small />}
      {media?.beats && !frozen && <BeatDots beats={media.beats} c={c} zoom={zoom} />}
      {frozen && <span className="badge-tag">❄ Freeze</span>}
      {c.disabled && <span className="badge-tag off">Off</span>}
      {c.transform.flip && <span className="badge-tag flip" title="Mirror">⇋</span>}
      {cache?.offline && <span className="offline-tag">Offline</span>}
      {(c.speed !== 1 || c.curve) && <span className="speed">{c.curve ? `〰 ${c.curve.name ?? 'Curve'}` : `${c.speed.toFixed(2)}×`}</span>}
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
function Waveform({ peaks, c, zoom, small }: { peaks: Uint8Array; c: Clip; zoom: number; small?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Canvas pixels are capped; very long clips are drawn smaller and stretched.
  const width = Math.max(1, Math.min(8000, Math.round(clipDuration(c) * zoom)));
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const h = cv.height;
    ctx.clearRect(0, 0, width, h);
    ctx.fillStyle = small ? 'rgba(111, 211, 155, 0.9)' : '#6fd39b';
    const secPerPx = clipDuration(c) / width;
    const gain = Math.min(2, c.volume);
    for (let x = 0; x < width; x++) {
      const a = Math.floor(srcAt(c, c.start + x * secPerPx) * PEAKS_PER_SEC);
      const b = Math.max(a + 1, Math.floor(srcAt(c, c.start + (x + 1) * secPerPx) * PEAKS_PER_SEC));
      let peak = 0;
      for (let i = a; i < b && i < peaks.length; i++) peak = Math.max(peak, peaks[i]);
      // dB scale (-48 dB = empty, 0 dB = full) so quiet speech still shows.
      const amp = Math.min(1, (peak / 255) * gain);
      const level = amp > 0 ? Math.max(0, 1 + (20 * Math.log10(amp)) / 48) : 0;
      const bar = Math.max(1, level * h);
      ctx.fillRect(x, h - bar, 1, bar);
    }
  }, [peaks, c.in, c.speed, c.volume, c.out, width, c, small]);
  return <canvas ref={ref} className={`waveform${small ? ' small' : ''}`} width={width} height={48} aria-hidden />;
}

/** Auto Beats: a dot on each beat inside the clip (thinned out when zoomed far out). */
function BeatDots({ beats, c, zoom }: { beats: Beats; c: Clip; zoom: number }) {
  const out: React.ReactNode[] = [];
  const kinds = useMemo(() => beatKinds(beats), [beats]);
  let last = -Infinity;
  beats.times.forEach((b, i) => {
    if (b < c.in || b > c.out) return;
    const x = (timeAt(c, b) - c.start) * zoom;
    // Zoomed far out: keep strong beats, drop the rest.
    if (x - last < 6 && kinds[i] === 0) return;
    last = x;
    out.push(<span key={b} className={`beat${kinds[i] === 2 ? ' drop' : kinds[i] === 1 ? ' strong' : ''}`} style={{ left: x }} />);
  });
  return <div className="beats" aria-hidden>{out}</div>;
}
