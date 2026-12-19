import { useEffect, useRef, useState } from 'react';
import { commit, toast, useStore } from '../store';
import type { Clip } from '../model/types';
import { DEFAULT_3D, MOVES, type Move3D } from '../model/photo3d';
import {
  CAM_PROPS, camAnimated, camAt, camKeyAt, camKeyTimes, clearCamKeys, LENS, presetCamera, setCam, toggleCamKey,
  type Camera3D, type CamProp, type CamValues,
} from '../model/camera3d';
import { cancelRender, depthOf, loadImage, make3dClip, remove3d, Scene3D, sourcePhoto } from '../lib/photo3d';
import { isDesktop } from '../lib/platform';
import { Slider, type KfControl } from './Properties';
import { tr } from '../i18n';

type Tool = 'orbit' | 'xy' | 'z';
const TOOLS: [Tool, string, string][] = [
  ['orbit', 'Orbit', 'Drag: camera subject ke chaaron taraf ghoomta hai (AE: Orbit Camera tool)'],
  ['xy', 'Track XY', 'Drag: camera left-right / upar-neeche khiskta hai (AE: Track XY Camera tool)'],
  ['z', 'Track Z', 'Drag upar-neeche: camera aage / peeche (dolly). Mouse wheel hamesha yahi karta hai.'],
];

/** Camera properties as shown (AE names); x, y, z shown ×100. */
const FIELDS: { p: CamProp; label: string; unit: string; k: number; min: number; max: number; step: number }[] = [
  { p: 'x', label: 'Position X', unit: '', k: 100, min: -40, max: 40, step: 0.1 },
  { p: 'y', label: 'Position Y', unit: '', k: 100, min: -40, max: 40, step: 0.1 },
  { p: 'z', label: 'Position Z', unit: '', k: 100, min: -80, max: 60, step: 0.1 },
  { p: 'pan', label: 'Pan (Y Rotation)', unit: '°', k: 1, min: -30, max: 30, step: 0.1 },
  { p: 'tilt', label: 'Tilt (X Rotation)', unit: '°', k: 1, min: -30, max: 30, step: 0.1 },
  { p: 'roll', label: 'Roll (Z Rotation)', unit: '°', k: 1, min: -45, max: 45, step: 0.1 },
  { p: 'zoom', label: 'Zoom (lens)', unit: 'mm', k: 1, min: 15, max: 200, step: 1 },
];

// The camera being worked on, per clip, kept while the panel is closed (until the clip is made).
const drafts = new Map<string, { cam: Camera3D; depth: number }>();

/** 3D Photo: depth from the photo and an After Effects style camera through it, rendered as a clip. */
export function Photo3DPanel({ clip }: { clip: Clip }) {
  const photo = useStore((s) => sourcePhoto(s.project, clip));
  const fps = useStore((s) => s.project.fps || 30);
  const seconds = (clip.out - clip.in) / (clip.speed || 1);
  const start = drafts.get(clip.id);
  const [cam, setCamState] = useState<Camera3D>(
    () => start?.cam ?? clip.photo3d?.camera ?? presetCamera(clip.photo3d?.move ?? DEFAULT_3D.move, clip.photo3d?.amount ?? DEFAULT_3D.amount, seconds),
  );
  const [depth, setDepth] = useState(start?.depth ?? clip.photo3d?.depth ?? DEFAULT_3D.depth);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState<Tool>('orbit');
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<{ text: string; pct: number } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene3D | null>(null);
  const drag = useRef<{ x: number; y: number; tool: Tool } | null>(null);
  const live = useRef({ cam, depth, t });
  live.current = { cam, depth, t };

  const update = (next: Camera3D) => {
    setCamState(next);
    drafts.set(clip.id, { cam: next, depth });
  };
  useEffect(() => {
    drafts.set(clip.id, { cam, depth });
  }, [depth]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new photo: forget the old view.
  useEffect(() => {
    setReady(false);
    scene.current = null;
  }, [photo?.id]);

  // Draw whenever the camera, depth or time changes.
  useEffect(() => {
    if (ready && !playing) scene.current?.draw(cam, depth, t, seconds);
  }, [ready, playing, cam, depth, t, seconds]);

  // Play: run through the clip once, then stop at the end.
  useEffect(() => {
    if (!ready || !playing) return;
    let raf = 0;
    const t0 = performance.now() - live.current.t * 1000;
    const loop = (now: number) => {
      const tt = Math.min(seconds, (now - t0) / 1000);
      setT(tt);
      scene.current?.draw(live.current.cam, live.current.depth, tt, seconds);
      if (tt >= seconds) setPlaying(false);
      else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ready, playing, seconds]);

  if (!photo) {
    return <p className="hint">3D sirf photo pe chalta hai: timeline pe ek photo select karo.</p>;
  }

  const look = async () => {
    try {
      setStep({ text: 'Depth nikal rahe hain', pct: 0 });
      const img = await loadImage(photo.url);
      const d = await depthOf(photo.path || photo.id, img, (pct) => setStep({ text: `3D model download (ek baar): ${pct}%`, pct }));
      const cv = canvas.current!;
      const k = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
      cv.width = Math.round(img.naturalWidth * k);
      cv.height = Math.round(img.naturalHeight * k);
      scene.current = new Scene3D(cv);
      scene.current.setPhoto(img, d);
      setReady(true);
    } catch (e) {
      toast(`3D nahi bana: ${(e as Error).message ?? e}`);
    }
    setStep(null);
  };

  const make = async () => {
    try {
      setPlaying(false);
      await make3dClip(clip.id, { move: clip.photo3d?.move ?? DEFAULT_3D.move, amount: 1, depth, camera: cam }, (text, pct) => setStep({ text, pct }));
      drafts.delete(clip.id);
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      toast(msg === 'Cancel' ? '3D clip cancel' : `3D clip nahi bana: ${msg}`);
    }
    setStep(null);
  };

  const focus = () => scene.current?.focus(depth) ?? 1.3;
  const preset = (m: Move3D) => {
    update(presetCamera(m, 1, seconds, focus()));
    setT(0);
  };
  const now = camAt(cam, t);
  const keyTimes = camKeyTimes(cam);
  const kf = (p: CamProp): KfControl => {
    const times = camKeyTimes(cam, [p]);
    const prev = times.filter((x) => x < t - 1e-3).pop();
    const next = times.find((x) => x > t + 1e-3);
    return {
      on: camKeyAt(cam, p, t) >= 0,
      animated: camAnimated(cam, p),
      disabled: false,
      toggle: () => update(toggleCamKey(cam, p, t)),
      prev: prev !== undefined ? () => setT(prev) : undefined,
      next: next !== undefined ? () => setT(next) : undefined,
    };
  };
  /** Change several properties at the current time (the mouse tools). */
  const change = (vals: Partial<CamValues>) => {
    let c = live.current.cam;
    for (const [p, v] of Object.entries(vals) as [CamProp, number][]) c = setCam(c, p, live.current.t, v);
    live.current.cam = c;
    update(c);
  };
  const keyAll = () => {
    let c = cam;
    for (const p of CAM_PROPS) if (camKeyAt(c, p, t) < 0) c = toggleCamKey(c, p, t);
    update(c);
  };

  // Mouse camera tools on the view (AE: C key tools). Wheel = dolly.
  const onDown = (e: React.PointerEvent) => {
    if (!ready) return;
    setPlaying(false);
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, tool: e.button === 1 ? 'xy' : e.button === 2 ? 'z' : tool };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = (e.currentTarget as Element).getBoundingClientRect();
    const dx = (e.clientX - d.x) / r.width, dy = (e.clientY - d.y) / r.height;
    d.x = e.clientX;
    d.y = e.clientY;
    const v = camAt(live.current.cam, live.current.t);
    if (d.tool === 'xy') change({ x: v.x - dx * 0.4, y: v.y + dy * 0.4 });
    else if (d.tool === 'z') change({ z: v.z - dy * 0.6 });
    else if (live.current.cam.poi) {
      // Orbit around the subject: turn the camera's position about the point it looks at.
      const F = focus();
      const [rx, ry, rz] = [v.x, v.y, v.z - F];
      const rad = Math.hypot(rx, ry, rz) || F;
      let yaw = Math.atan2(rx, -rz) - dx * 0.6;
      let pitch = Math.asin(Math.max(-1, Math.min(1, ry / rad))) + dy * 0.6;
      yaw = Math.max(-1.2, Math.min(1.2, yaw));
      pitch = Math.max(-1, Math.min(1, pitch));
      change({ x: rad * Math.sin(yaw) * Math.cos(pitch), y: rad * Math.sin(pitch), z: F - rad * Math.cos(yaw) * Math.cos(pitch) });
    } else change({ pan: v.pan + dx * 40, tilt: v.tilt - dy * 40 });
  };
  const onUp = () => {
    drag.current = null;
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!ready) return;
    const v = camAt(live.current.cam, live.current.t);
    change({ z: v.z - Math.max(-200, Math.min(200, e.deltaY)) * 0.0006 });
  };

  const portrait = (photo.height ?? 1) > (photo.width ?? 1);
  return (
    <div className="photo3d">
      <div className="photo3d-view" style={{ aspectRatio: `${photo.width ?? 16} / ${photo.height ?? 9}`, maxWidth: portrait ? 240 : '100%' }}>
        <canvas
          ref={canvas}
          aria-label="3D preview"
          style={{ display: ready ? 'block' : 'none', cursor: tool === 'orbit' ? 'grab' : tool === 'xy' ? 'move' : 'ns-resize', touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onWheel={onWheel}
          onContextMenu={(e) => e.preventDefault()}
        />
        {!ready && (
          <button className="btn" disabled={!!step} onClick={() => void look()}>3D preview dekho</button>
        )}
      </div>

      <div className="seg cam-tools" role="group" aria-label="Camera tool">
        {TOOLS.map(([id, label, hint]) => (
          <button key={id} aria-pressed={tool === id} className={tool === id ? 'on' : ''} title={tr(hint)} onClick={() => setTool(id)}>{label}</button>
        ))}
      </div>

      <div className="cam-time">
        <button className="btn small" disabled={!ready} onClick={() => { if (!playing && t >= seconds - 1e-3) setT(0); setPlaying(!playing); }} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <div className="cam-track">
          <input type="range" min={0} max={seconds} step={1 / fps} value={t} aria-label="Camera time"
            onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} />
          {keyTimes.map((k) => (
            <span key={k} className="cam-key" style={{ left: `${(k / Math.max(1e-6, seconds)) * 100}%` }} onClick={() => setT(k)} />
          ))}
        </div>
        <span className="num">{t.toFixed(2)}s</span>
      </div>

      <div className="card-box">
        <b>Camera (After Effects jaisa)</b>
        <div className="inline" style={{ flexWrap: 'wrap' }}>
            <button className="btn small" onClick={keyAll} title="Is time pe saari properties ka keyframe">◆ Sab ka keyframe</button>
          <button className="btn small" disabled={!keyTimes.length} onClick={() => update(clearCamKeys(cam, t))} title="Saare keyframe hatao (camera abhi wali jagah ruk jaata hai)">Saare keyframe hatao</button>
        </div>
        {FIELDS.map((f) => (
          <Slider key={f.p} label={f.label} unit={f.unit} value={now[f.p] * f.k} min={f.min} max={f.max} lo={f.min * 4} hi={f.max * 4} step={f.step}
            reset={f.p === 'zoom' ? LENS : 0} onChange={(v) => update(setCam(cam, f.p, t, v / f.k))} kf={kf(f.p)} />
        ))}
        <label className="check">
          <input type="checkbox" checked={cam.poi} onChange={(e) => update({ ...cam, poi: e.target.checked })} />
          <span>Point of Interest: camera hamesha subject ko dekhe</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={cam.autoZoom} onChange={(e) => update({ ...cam, autoZoom: e.target.checked })} />
          <span>Auto zoom: photo ke kinare kabhi na dikhein</span>
        </label>
      </div>

      <Slider label="Gehraai (depth)" unit="" value={depth} min={0.2} max={1.5} step={0.05} reset={DEFAULT_3D.depth} onChange={(v) => setDepth(v)} />

      <div className="field">
        <span className="lbl">Shuruaat ke liye preset (keyframe ban jaate hain, phir badlo)</span>
        <div className="anim-grid" role="group" aria-label="Camera preset">
          {MOVES.map((m) => (
            <button key={m.id} title={tr(m.hint)} onClick={() => preset(m.id)}>{m.label}</button>
          ))}
        </div>
      </div>

      {step && (
        <>
          <progress max={100} value={step.pct} style={{ width: '100%' }} aria-label="3D progress" />
          <div className="inline"><span className="hint" style={{ margin: 0, flex: 1 }}>{step.text}</span><button className="btn small" onClick={cancelRender}>Cancel</button></div>
        </>
      )}
      <div className="inline">
        <button className="btn primary" disabled={!!step || !isDesktop} onClick={() => void make()}>
          {clip.photo3d ? '3D clip dobara banao' : '3D clip banao'}
        </button>
        {clip.photo3d && (
          <button className="btn" disabled={!!step} onClick={() => { commit((p) => remove3d(p, clip.id)); toast('Wapas photo lag gayi'); }}>Wapas photo</button>
        )}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        <span>After Effects jaisa camera: ◆ dabao = us property ka keyframe. Time aage le jao, value badlo: naya keyframe khud lagta hai. Preview pe drag karo (Orbit / Track XY / Track Z), wheel = aage-peeche. Right drag = Track Z, middle drag = Track XY.</span>{' '}
        <span>AI is photo ki depth nikalta hai (is computer pe; pehli baar ~50 MB model download).</span>{' '}
        <span>{`${seconds.toFixed(1)} sec × ${fps} fps ki video banti hai (Downloads › TFS Pro › 3D Photo) aur photo ki jagah lagti hai.`}</span>{' '}
        <span>Camera bahut zyada ghumane pe kinaaron pe (baal, haath, photo ke peeche) khinchaav dikhega: photo mein jo chhupa hai wo AI nahi bana sakta.</span>
      </p>
    </div>
  );
}
