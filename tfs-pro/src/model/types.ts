// Core data model for a TFS Pro project. All times are in seconds.
import type { Photo3D } from './photo3d';

export type MediaKind = 'video' | 'audio' | 'image';

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  /** Absolute file path on disk (desktop app) or empty in the browser preview. */
  path: string;
  /** Video colour: HDR (HLG from DJI / iPhone, or PQ) is converted to normal colour for preview and export. Unknown on old projects. */
  color?: 'sdr' | 'hlg' | 'pq';
  /** URL the preview can load: asset:// in the desktop app, blob: in the browser. */
  url: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  thumb?: string;
  /** Preview plays a 720p H.264 proxy (HEVC, 10-bit, 4K…). Export always uses the original file. */
  needsProxy?: boolean;
  /** The webview can play the original (8-bit H.264) while its proxy is being made. */
  playable?: boolean;
  /** Media panel folder, like "Kedarnath/Day 1". Empty = top level. */
  bin?: string;
  /** Auto Beats: tempo and beat times (source seconds). */
  beats?: Beats;
  /** Reference only (Guide Track): never exported. */
  reference?: boolean;
  /** Licence of generated or bought music / SFX, kept with the project (e.g. "ElevenLabs Music · commercial use"). */
  license?: string;
}

export interface Beats {
  bpm: number;
  times: number[];
  /** Per beat, 0..1: how hard the kick hits (Strong). */
  strength?: number[];
  /** Per beat, 0..1: how loud that part of the song is (Drop / chorus). */
  energy?: number[];
}

export type TrackKind = 'video' | 'audio' | 'text';

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  /** The main track: with Magnet on, its clips always stay packed from 0 with no gaps. */
  main?: boolean;
  /** The Auto Captions track. */
  captions?: boolean;
  /** Guide Track: a reference video or song for timing. Seen and heard in the preview, never exported. */
  guide?: boolean;
  locked: boolean;
  hidden: boolean;
  muted: boolean;
}

export interface Transform {
  /** 1 = fit inside the frame. */
  scale: number;
  /** Offset from centre, as a fraction of frame width / height. */
  x: number;
  y: number;
  rotation: number;
  opacity: number;
  /** Mirror (left-right flip). */
  flip?: boolean;
  /** After Effects style 3D layer: the clip can move in depth and turn on all three axes, seen through the camera. */
  d3?: boolean;
  /** Depth (3D layer), as a fraction of frame width. Like After Effects: minus = towards the camera, plus = away. */
  z?: number;
  /** Turn around the horizontal (X) and vertical (Y) axes, in degrees (3D layer). `rotation` is the Z turn. */
  rx?: number;
  ry?: number;
}

export interface TextStyle {
  text: string;
  font: string;
  /** Font size as a fraction of frame height. */
  size: number;
  color: string;
  bold: boolean;
  background: string | null;
  /** Outline colour (captions), or none. */
  stroke?: string | null;
  /** Karaoke captions: how the spoken word shows, and its colour. */
  karaoke?: { mode: KaraokeMode; color: string };
  /** Letter / word / line animation (Text Preset Builder). Takes the place of karaoke while set. */
  fx?: TextFx;
}
export type KaraokeMode = 'highlight' | 'fill' | 'pop';

/** How each piece of the text comes in (or goes out): from these values to its normal look. */
export interface TextFxPhase {
  /** Seconds per piece. */
  d: number;
  /** Opacity it starts from (in) or ends at (out), 0..1. */
  opacity: number;
  /** Move, in font sizes (1 = one letter height). */
  dx: number;
  dy: number;
  /** Size it starts from (in) or ends at (out); 1 = normal. */
  scale: number;
  /** Turn it starts from (in) or ends at (out), in degrees, each piece around its own centre. */
  rot?: number;
  ease: Ease;
}
export type TextFxUnit = 'letter' | 'word' | 'line';
export type TextFxOrder = 'forward' | 'reverse' | 'center' | 'random';
export interface TextFx {
  unit: TextFxUnit;
  /** Seconds between one piece starting and the next. */
  stagger: number;
  order: TextFxOrder;
  in?: TextFxPhase;
  out?: TextFxPhase;
}

export interface Clip {
  id: string;
  trackId: string;
  /** Media for video, image and audio clips; null for text clips. */
  mediaId: string | null;
  /** Position on the timeline. */
  start: number;
  /** Source in and out points (seconds of the source media). For images and text, 0..length. */
  in: number;
  out: number;
  speed: number;
  volume: number;
  transform: Transform;
  text?: TextStyle;
  /** Animated properties. Keyframe times are in source seconds (clip.in..clip.out), so they stay on the same frame when the clip is trimmed or split. */
  keyframes?: Keyframes;
  /** Transition into this clip from the clip before it on the same track, centred on the cut. */
  transition?: Transition;
  /** Clips that share a link id move, trim and delete together (Linkage). */
  linkId?: string;
  /** Freeze frame: shows this source time as a still for the clip's whole length (in..out is just its length). */
  freeze?: number;
  /** Switched off (CapCut V): stays on the timeline but is not seen or heard. */
  disabled?: boolean;
  /** Made by Auto Captions (replaced when captions are made again). */
  caption?: boolean;
  /** Karaoke: when each word of the text starts, in seconds from the clip's start. */
  wordTimes?: number[];
  /** In / out / loop animation presets (turned into keyframes when drawn, so they follow trims). */
  anim?: ClipAnim;
  /** 3D effects (3D tab): in / out / loop presets, turned into 3D keyframes when drawn. */
  fx3d?: import('./fx3d').Fx3D;
  /** Colour adjustments and LUT (Color page). */
  color?: ColorGrade;
  /** Speed curve: speed shape over the clip; `speed` stays the average, so the length is unchanged. */
  curve?: SpeedCurve;
  /** Slow motion between frames: blend (fast) or optical flow (smooth, slow to export). */
  smooth?: 'blend' | 'flow';
  /** Shape mask (CapCut Mask), in the clip's own frame: it moves, scales and turns with the clip. */
  mask?: Mask;
  /** AI person cutout (CapCut Auto cutout): a mask picture per frame, found by the segmentation model. */
  cutout?: Cutout;
  /** 3D Photo: this clip is a camera move rendered from a photo (kept to make it again or go back). */
  photo3d?: Photo3D;
  /** Motion tracking result (Track tab): the box's path through the clip, for Follow and Stabilize. */
  tracking?: Tracking;
  /** Video effects (Effects tab), drawn in a fixed order after the colour grade. */
  effects?: ClipEffect[];
}

export type EffectId = 'blur' | 'glow' | 'glitch' | 'rgb' | 'shake' | 'flash' | 'leak' | 'grain' | 'vignette' | 'vhs' | 'pixel' | 'sharpen' | 'oldfilm';
export interface ClipEffect {
  id: EffectId;
  /** 0..1 */
  amount: number;
  /** Moving effects: 0.25..4 (1 = normal). */
  speed?: number;
}

/** Box in 0..1 of the source frame: centre and size. */
export interface TrackBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Tracked centre at source time t, in 0..1 of the source frame. */
export interface TrackPoint {
  t: number;
  x: number;
  y: number;
}
export interface Tracking {
  box: TrackBox;
  /** Source time of the frame the box was drawn on. */
  at: number;
  path: TrackPoint[];
  /** Source time where the box was lost, if it was. */
  lostAt?: number;
  /** How much of the tracker's shake is taken out before a layer follows (0..100, default 50). */
  smooth?: number;
}

export interface Cutout {
  /** Folder of 00000.png, 00001.png …: white pictures whose alpha is how sure the model is it is a person. */
  dir: string;
  /** Frames per second of source time; frame 0 is at `from`. */
  fps: number;
  from: number;
  count: number;
  /** Size of the mask pictures. */
  w: number;
  h: number;
  /** Show everything but the person. */
  invert?: boolean;
  /** Object cutout: the point the user clicked (fractions of the frame) and its source time. */
  object?: { x: number; y: number; at: number };
}

export type MaskShape = 'linear' | 'mirror' | 'circle' | 'rect' | 'heart' | 'star';
export interface Mask {
  shape: MaskShape;
  /** Centre, offset from the clip's centre as a fraction of its width / height. */
  x: number;
  y: number;
  /** Size as a fraction of the clip's width / height (mirror: h is the band). */
  w: number;
  h: number;
  rotation: number;
  /** Soft edge, 0..1. */
  feather: number;
  /** Rectangle corner roundness, 0..1. */
  round: number;
  invert: boolean;
  /** Power window: move with the clip's motion tracking (Track tab). */
  follow?: boolean;
}

/** Speed at points across the clip (x 0..1 along the clip, v a multiplier, scaled so the average is 1). */
export interface SpeedCurve {
  name?: string;
  pts: { x: number; v: number }[];
}

/** A colour wheel: x, y push the colour (inside the unit disc, Cb / Cr directions), m is the master ring (-1..1). */
export interface Wheel {
  x: number;
  y: number;
  m: number;
}
export interface Wheels {
  lift: Wheel;
  gamma: Wheel;
  gain: Wheel;
  offset: Wheel;
}
/** Curve points [x, y], both 0..1. Hue and Luma-vs-Sat curves: y 0.5 = untouched. */
export type CurvePts = [number, number][];
export interface Curves {
  y?: CurvePts;
  r?: CurvePts;
  g?: CurvePts;
  b?: CurvePts;
  hueSat?: CurvePts;
  hueHue?: CurvePts;
  lumSat?: CurvePts;
}
/** HSL qualifier: picks a colour range (hue 0..1 with red at 0) and changes only that. */
export interface Qualifier {
  hue: number;
  /** Half width of the hue range (0..0.5 of the circle). */
  width: number;
  sat: [number, number];
  lum: [number, number];
  /** Edge softness (0..0.3). */
  soft: number;
  invert?: boolean;
  /** Changes inside the selection. */
  hueShift: number;
  satAdj: number;
  expAdj: number;
}
/** One set of corrections: sliders run -1..1 (0 = untouched) except exposure (stops). */
export interface Correction {
  exposure: number;
  temperature: number;
  tint: number;
  contrast: number;
  highlights: number;
  shadows: number;
  saturation: number;
  vibrance: number;
  wheels?: Wheels;
  curves?: Curves;
  qual?: Qualifier;
}
/** Colour statistics (Lab mean and spread) used by Color Match. */
export interface ColorStats {
  m: [number, number, number];
  s: [number, number, number];
  /** Tone: the 5th, 50th and 95th percentile of L. */
  q?: [number, number, number];
  /** The grade's colour cast (a, b, evidence) in shadows, mids, highlights and overall, read from near-neutral, non-skin pixels. */
  cast?: [number, number, number][];
  /** Mean chroma of the non-skin pixels. */
  c?: number;
}
export interface ColorMatch {
  ref: string;
  from: ColorStats;
  to: ColorStats;
  strength: number;
  skin: boolean;
}
/** A serial node after the first one (DaVinci style), each with its own corrections. */
export interface ColorNode extends Correction {
  id: string;
  name: string;
  off?: boolean;
  /** Power window: this node's grade shows only inside the shape (soft edge, invert). */
  window?: Mask;
  /** Parallel with the node above: both get the same picture, their results are averaged (DaVinci parallel node). */
  parallel?: boolean;
}
/** Colour grade of a clip: node 1 (sliders, wheels, curves, qualifier, LUT, Color Match) and more nodes after it. */
export interface ColorGrade extends Correction {
  /** A .cube LUT (e.g. DJI D-Log M to Rec.709), applied after exposure and white balance. */
  lut?: { path: string; name: string; amount: number };
  match?: ColorMatch;
  nodes?: ColorNode[];
}

export interface ClipAnim {
  in?: { id: string; d: number };
  out?: { id: string; d: number };
  loop?: { id: string; d: number };
}

export type TransitionType =
  | 'dissolve' | 'black' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'push-left' | 'push-right' | 'zoom-in' | 'zoom-out'
  // TFS's own presets.
  | 'tfs-whip-left' | 'tfs-whip-right' | 'tfs-zoom-through' | 'tfs-spin' | 'tfs-shake';
export interface Transition {
  type: TransitionType;
  /** Seconds; half before the cut, half after. */
  duration: number;
}

export type KfProp = 'scale' | 'x' | 'y' | 'rotation' | 'opacity' | 'volume' | 'z' | 'rx' | 'ry';
/** How the value moves from this keyframe to the next (CapCut: Ease Out looks the most natural). */
/** 'hold': the value stays until the next keyframe (a step; used for frame-by-frame stabilization). */
export type Ease = 'linear' | 'out' | 'in' | 'inout' | 'back' | 'hold';
export interface Keyframe {
  t: number;
  v: number;
  ease?: Ease;
}
export type Keyframes = Partial<Record<KfProp, Keyframe[]>>;

export interface Marker {
  id: string;
  time: number;
  color: string;
  label: string;
}

export type Aspect = '9:16' | '16:9' | '1:1' | '4:5';

export interface Project {
  version: 1;
  id: string;
  name: string;
  aspect: Aspect;
  fps: number;
  media: MediaItem[];
  tracks: Track[];
  clips: Clip[];
  markers: Marker[];
  /** Media panel folders the user made (folders with media in them are known from the media). */
  bins?: string[];
  /** Team review: where the project is (draft → review → approved / changes) and the notes on it. */
  review?: Review;
  /** The comp Camera (After Effects style) that sees every 3D layer; none = the default 50 mm camera. */
  camera?: import('./camera3d').Camera3D;
  updatedAt: number;
}

export type ReviewStatus = 'draft' | 'review' | 'changes' | 'approved';

export interface ReviewNote {
  by: string;
  /** Milliseconds since 1970. */
  at: number;
  /** The status this note moved the project to. */
  status: ReviewStatus;
  text: string;
}

export interface Review {
  status: ReviewStatus;
  notes: ReviewNote[];
}

export const ASPECT_SIZE: Record<Aspect, { w: number; h: number }> = {
  '9:16': { w: 1080, h: 1920 },
  '16:9': { w: 1920, h: 1080 },
  '1:1': { w: 1080, h: 1080 },
  '4:5': { w: 1080, h: 1350 },
};

export const defaultTransform = (): Transform => ({ scale: 1, x: 0, y: 0, rotation: 0, opacity: 1 });

let counter = 0;
export const uid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newProject(name = 'Untitled project', aspect: Aspect = '9:16'): Project {
  return {
    version: 1,
    id: uid('prj'),
    name,
    aspect,
    fps: 30,
    media: [],
    tracks: [
      { id: 'tr_text', kind: 'text', name: 'Text', locked: false, hidden: false, muted: false },
      { id: 'tr_overlay', kind: 'video', name: 'Overlay', locked: false, hidden: false, muted: false },
      { id: 'tr_main', kind: 'video', name: 'Main', main: true, locked: false, hidden: false, muted: false },
      { id: 'tr_audio', kind: 'audio', name: 'Audio', locked: false, hidden: false, muted: false },
    ],
    clips: [],
    markers: [],
    updatedAt: Date.now(),
  };
}
