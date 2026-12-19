import { uses3d } from '../model/keyframes';
import { has3dFx } from '../model/fx3d';
import { getState, setState, toast, useStore } from '../store';
import { ASPECT_SIZE, type Project } from '../model/types';
import {
  CAM_PROPS, camAnimated, camAt, camKeyAt, camKeyTimes, clearCamKeys, defaultCamera, LENS, setCam, toggleCamKey,
  type Camera3D, type CamProp, type CamValues,
} from '../model/camera3d';
import { useState } from 'react';
import { applyCamMove, CAM_MOVES, ZOOM } from '../model/three';
import { liveEdit, Slider, type KfControl } from './Properties';

const camOf = (p: Project): Camera3D => p.camera ?? defaultCamera();

/** Picture clips (video, photo, text) that the camera can see once they are 3D layers. */
const pictureClips = (p: Project) => {
  const tracks = new Set(p.tracks.filter((t) => t.kind !== 'audio' && !t.guide).map((t) => t.id));
  return p.clips.filter((c) => tracks.has(c.trackId) && (c.text || p.media.find((m) => m.id === c.mediaId)?.kind !== 'audio'));
};

/** Make every picture clip a 3D layer (the camera only sees 3D layers). */
export function allTo3d(p: Project): Project {
  const ids = new Set(pictureClips(p).map((c) => c.id));
  return { ...p, clips: p.clips.map((c) => (ids.has(c.id) && !c.transform.d3 ? { ...c, transform: { ...c.transform, d3: true } } : c)) };
}

/**
 * Change the comp camera (live while dragging, one undo step on release).
 * With no 3D layer yet, every picture clip becomes one, so the camera visibly does something.
 */
export function editCamera(fn: (c: Camera3D) => Camera3D, final: boolean) {
  const none = !getState().project.clips.some((c) => uses3d(c) || has3dFx(c));
  liveEdit((p) => {
    const q = none ? allTo3d(p) : p;
    return { ...q, camera: fn(camOf(q)) };
  }, final);
  if (none && final && getState().project.clips.some((c) => uses3d(c) || has3dFx(c))) toast('Camera ke liye saari clips 3D Layer ban gayi (Ctrl+Z se wapas)');
}

/** Set several camera values at the playhead. */
function setMany(c: Camera3D, T: number, vals: Partial<CamValues>): Camera3D {
  let out = c;
  for (const [p, v] of Object.entries(vals) as [CamProp, number][]) out = setCam(out, p, T, v);
  return out;
}

/**
 * A camera tool drag on the preview: dx, dy = how far since the drag began (fractions of the stage).
 * Orbit: around the frame centre (Point of Interest); Track XY: sideways / up-down; Track Z: forward / back.
 */
export function cameraToolStep(tool: 'orbit' | 'xy' | 'z', dx: number, dy: number, final: boolean) {
  const s = getState();
  const { w: W, h: H } = ASPECT_SIZE[s.project.aspect];
  const T = s.playhead;
  editCamera((c) => {
    const v = camAt(c, T);
    if (tool === 'xy') return setMany(c, T, { x: v.x - dx, y: v.y - dy });
    if (tool === 'z') return setMany(c, T, { z: v.z - dy * 1.5 });
    if (!c.poi) return setMany(c, T, { pan: v.pan + dx * 60, tilt: v.tilt - dy * 60 });
    // Orbit around (0, 0, 0): world axes x right, y down, z away.
    const D = ZOOM * W;
    const pos = [v.x * W, v.y * H, -D + v.z * W];
    const r = Math.hypot(pos[0], pos[1], pos[2]) || D;
    let yaw = Math.atan2(pos[0], -pos[2]) - dx * 1.5;
    let pitch = Math.asin(Math.max(-1, Math.min(1, -pos[1] / r))) + dy * 1.5;
    yaw = Math.max(-Math.PI * 0.95, Math.min(Math.PI * 0.95, yaw));
    pitch = Math.max(-1.4, Math.min(1.4, pitch));
    const nx = r * Math.sin(yaw) * Math.cos(pitch), ny = -r * Math.sin(pitch), nz = -r * Math.cos(yaw) * Math.cos(pitch);
    return setMany(c, T, { x: nx / W, y: ny / H, z: (nz + D) / W });
  }, final);
}

const TOOLS: ['off' | 'orbit' | 'xy' | 'z', string, string][] = [
  ['off', 'Off', 'Preview pe drag = clip khiskao (normal)'],
  ['orbit', 'Orbit', 'Preview pe drag: camera frame ke beech ke chaaron taraf ghoomta hai (AE: Orbit Camera tool)'],
  ['xy', 'Track XY', 'Preview pe drag: camera left-right / upar-neeche khiskta hai'],
  ['z', 'Track Z', 'Preview pe drag upar-neeche: camera aage / peeche (dolly)'],
];

/** The comp Camera (After Effects style): one camera for every 3D layer of the project. */
export function CameraPanel() {
  const project = useStore((s) => s.project);
  const T = useStore((s) => s.playhead);
  const tool = useStore((s) => s.camTool);
  const { w: W, h: H } = ASPECT_SIZE[project.aspect];
  const cam = camOf(project);
  const now = camAt(cam, T);
  const has3d = project.clips.some((c) => uses3d(c) || has3dFx(c));
  const keyTimes = camKeyTimes(cam);
  const [dur, setDur] = useState(3);

  const kf = (p: CamProp): KfControl => {
    const times = camKeyTimes(cam, [p]);
    const prev = times.filter((x) => x < T - 1e-3).pop();
    const next = times.find((x) => x > T + 1e-3);
    return {
      on: camKeyAt(cam, p, T) >= 0,
      animated: camAnimated(cam, p),
      disabled: false,
      toggle: () => editCamera((c) => toggleCamKey(c, p, T), true),
      prev: prev !== undefined ? () => setState({ playhead: prev, playing: false }) : undefined,
      next: next !== undefined ? () => setState({ playhead: next, playing: false }) : undefined,
    };
  };
  // Shown values: px like the layers (Y up = plus), Z plus = forward.
  const fields: { p: CamProp; label: string; unit: string; show: (v: number) => number; back: (v: number) => number; min: number; max: number; step: number; reset: number }[] = [
    { p: 'x', label: 'Position X', unit: 'px', show: (v) => v * W, back: (v) => v / W, min: -W, max: W, step: 1, reset: 0 },
    { p: 'y', label: 'Position Y', unit: 'px', show: (v) => -v * H, back: (v) => -v / H, min: -H, max: H, step: 1, reset: 0 },
    { p: 'z', label: 'Position Z', unit: 'px', show: (v) => v * W, back: (v) => v / W, min: -2 * W, max: W * 1.3, step: 1, reset: 0 },
    { p: 'pan', label: 'Pan (Y Rotation)', unit: '°', show: (v) => v, back: (v) => v, min: -90, max: 90, step: 0.1, reset: 0 },
    { p: 'tilt', label: 'Tilt (X Rotation)', unit: '°', show: (v) => v, back: (v) => v, min: -90, max: 90, step: 0.1, reset: 0 },
    { p: 'roll', label: 'Roll (Z Rotation)', unit: '°', show: (v) => v, back: (v) => v, min: -180, max: 180, step: 0.1, reset: 0 },
    { p: 'zoom', label: 'Zoom (lens)', unit: 'mm', show: (v) => v, back: (v) => v, min: 15, max: 200, step: 1, reset: LENS },
  ];
  const focusFields: typeof fields = [
    { p: 'blur', label: 'Blur (kitna)', unit: '%', show: (v) => v, back: (v) => v, min: 0, max: 200, step: 1, reset: 0 },
    { p: 'focus', label: 'Focus distance', unit: 'px', show: (v) => v * W, back: (v) => v / W, min: 100, max: 4 * W, step: 1, reset: Math.round(ZOOM * W) },
  ];

  return (
    <>
      <div className="panel-head"><h2>Camera</h2><button className="btn small" onClick={() => setState({ cameraOpen: false, camTool: 'off' })}>Band karo</button></div>
      <p className="hint" style={{ marginTop: 0 }}>
        After Effects jaisa ek hi camera poore project ke liye: saari <b>3D Layer</b> wali clips (video, photo, text) isi se dikhti hain. Normal (2D) clips pe asar nahi.
      </p>
      {!has3d && (
        <div className="card-box">
          <p className="hint" style={{ margin: 0 }}>Camera sirf <b>3D Layer</b> wali clips pe chalta hai, abhi koi nahi hai. Camera chalate hi saari clips khud 3D Layer ban jaayengi, ya abhi bana do:</p>
          <button className="btn primary" disabled={!pictureClips(project).length} onClick={() => liveEdit(allTo3d, true)}>Saari clips 3D Layer banao</button>
        </div>
      )}
      <div className="field">
        <span className="lbl">Preview pe camera tool</span>
        <div className="seg" role="group" aria-label="Camera tool">
          {TOOLS.map(([id, label, hint]) => (
            <button key={id} aria-pressed={tool === id} title={hint} onClick={() => setState({ camTool: id })}>{label}</button>
          ))}
        </div>
      </div>
      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <button className="btn small" onClick={() => editCamera((c) => CAM_PROPS.reduce((x, p) => (camKeyAt(x, p, T) < 0 ? toggleCamKey(x, p, T) : x), c), true)} title="Is time pe saari properties ka keyframe">◆ Sab ka keyframe</button>
        <button className="btn small" disabled={!keyTimes.length} onClick={() => editCamera((c) => clearCamKeys(c, T), true)} title="Saare keyframe hatao (camera abhi wali jagah ruk jaata hai)">Saare keyframe hatao</button>
        <button className="btn small" disabled={!project.camera} onClick={() => liveEdit((p) => ({ ...p, camera: undefined }), true)} title="Camera wapas shuru wali jagah (50 mm, seedha)">Camera reset</button>
      </div>
      <div className="card-box">
        <b>Camera moves (ek click)</b>
        <p className="hint" style={{ margin: 0 }}>Playhead se shuru hoke itne second ka move: keyframes khud ban jaate hain, phir neeche badlo.</p>
        <Slider label="Kitni der" unit="s" value={dur} min={0.5} max={10} step={0.1} reset={3} onChange={(v) => setDur(v)} />
        <div className="anim-grid" role="group" aria-label="Camera moves">
          {CAM_MOVES.map((m) => (
            <button key={m.id} title={m.hint} onClick={() => editCamera((c) => applyCamMove(c, m.id, getState().playhead, dur, W, H), true)}>{m.label}</button>
          ))}
        </div>
      </div>
      {fields.map((f) => (
        <Slider key={f.p} label={f.label} unit={f.unit} value={f.show(now[f.p])} min={f.min} max={f.max} lo={f.min * 5} hi={f.max * 5} step={f.step} reset={f.reset}
          onChange={(v, final) => editCamera((c) => setCam(c, f.p, getState().playhead, f.back(v)), final)} kf={kf(f.p)} />
      ))}
      <div className="card-box">
        <b>Focus blur (Depth of Field)</b>
        <p className="hint" style={{ margin: 0 }}>Focus distance pe layer saaf, usse aage-peeche wali layers dhundhli. Blur 0 = band.</p>
        {focusFields.map((f) => (
          <Slider key={f.p} label={f.label} unit={f.unit} value={f.show(now[f.p])} min={f.min} max={f.max} lo={f.min} hi={f.max * 5} step={f.step} reset={f.reset}
            onChange={(v, final) => editCamera((c) => setCam(c, f.p, getState().playhead, f.back(v)), final)} kf={kf(f.p)} />
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={cam.poi} onChange={(e) => editCamera((c) => ({ ...c, poi: e.target.checked }), true)} />
        <span>Point of Interest: camera hamesha frame ke beech ko dekhe (Orbit ke liye)</span>
      </label>
      <p className="hint">
        ◆ dabao = keyframe (playhead pe). Playhead aage le jao, value badlo: naya keyframe khud lagta hai. Position Z plus = camera aage (layers paas), minus = peeche. Zoom 50 mm = normal.
      </p>
    </>
  );
}
