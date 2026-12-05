// Transitions between two clips on the same track, centred on the cut.
// The outgoing clip plays on for half the transition and the incoming one starts half early (frozen frames
// when the file has nothing more). The effect itself becomes extra keyframes, so preview and export
// animate it the same way they animate keyframes.
import { Clip, KfProp, Keyframe, MediaItem, Project, TransitionType } from './types';
import { clipDuration, clipEnd, FRAME } from './timeline';
import { keys, srcTime, timelineTime, valueAt } from './keyframes';

export const TRANSITIONS: { type: TransitionType; name: string; tfs?: boolean; d?: number }[] = [
  { type: 'dissolve', name: 'Dissolve' },
  { type: 'black', name: 'Black fade' },
  { type: 'slide-left', name: 'Slide left' },
  { type: 'slide-right', name: 'Slide right' },
  { type: 'slide-up', name: 'Slide up' },
  { type: 'slide-down', name: 'Slide down' },
  { type: 'push-left', name: 'Push left' },
  { type: 'push-right', name: 'Push right' },
  { type: 'zoom-in', name: 'Zoom in' },
  { type: 'zoom-out', name: 'Zoom out' },
  // TFS presets: short and punchy, for reels.
  { type: 'tfs-whip-left', name: 'Whip left', tfs: true, d: 0.3 },
  { type: 'tfs-whip-right', name: 'Whip right', tfs: true, d: 0.3 },
  { type: 'tfs-zoom-through', name: 'Zoom through', tfs: true, d: 0.4 },
  { type: 'tfs-spin', name: 'Spin', tfs: true, d: 0.5 },
  { type: 'tfs-shake', name: 'Shake cut', tfs: true, d: 0.3 },
];

/** Default length of a transition type. */
export const transitionLength = (type: TransitionType) => TRANSITIONS.find((t) => t.type === type)?.d ?? DEFAULT_TRANSITION;

export const DEFAULT_TRANSITION = 0.5;
export const MAX_TRANSITION = 2;

/** The clip that ends where this one starts on the same track. */
export function previousClip(p: Project, c: Clip): Clip | undefined {
  return p.clips.find((x) => x.trackId === c.trackId && x.id !== c.id && Math.abs(clipEnd(x) - c.start) < FRAME / 2);
}

/** Longest transition that fits: neither clip may be used up. */
export function maxTransition(p: Project, c: Clip): number {
  const prev = previousClip(p, c);
  return Math.min(MAX_TRANSITION, clipDuration(c), prev ? clipDuration(prev) : MAX_TRANSITION);
}

/** Transitions only go on picture clips (video and photos). */
export function canTransition(p: Project, c: Clip): boolean {
  if (c.text || !c.mediaId) return false;
  const m = p.media.find((x) => x.id === c.mediaId);
  return !!m && m.kind !== 'audio';
}

const smooth = (x: number) => x * x * (3 - 2 * x);
/** Sharp start and stop, fast middle (whip pan). */
const whip = (x: number) => (x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2);
/** 0 before a, 1 after b, smooth between. */
const step = (a: number, b: number, x: number) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));
/** Decaying shake around 0 (fraction of the frame). */
const shake = (x: number) => 0.035 * Math.sin(x * 46) * Math.exp(-3 * x);

/** Layer the effect on top of a property over [t0, t1]: one keyframe per frame inside, the clip's own keyframes outside. */
function overlay(c: Clip, prop: KfProp, t0: number, t1: number, fps: number, f: (p: number, base: number) => number): Clip {
  const outside = keys(c, prop).filter((k) => {
    const T = timelineTime(c, k.t);
    return T < t0 - 1e-6 || T > t1 + 1e-6;
  });
  const n = Math.max(2, Math.ceil((t1 - t0) * fps));
  const inside: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const T = t0 + ((t1 - t0) * i) / n;
    inside.push({ t: srcTime(c, T), v: f(i / n, valueAt(c, prop, T)) });
  }
  return { ...c, keyframes: { ...c.keyframes, [prop]: [...outside, ...inside].sort((a, b) => a.t - b.t) } };
}

export interface RenderClip extends Clip {
  /** Seconds of frozen first frame needed before the source starts (no frames before 0). */
  padStart?: number;
  /** Seconds of frozen last frame needed after the source ends. */
  padEnd?: number;
}

/**
 * Picture clips as they are drawn: stretched over their transitions, with the effect as keyframes.
 * Audio is not changed by transitions.
 */
export function renderClips(p: Project, fps = 30): RenderClip[] {
  const out = new Map<string, RenderClip>(p.clips.map((c) => [c.id, { ...c }]));
  const media = (c: Clip) => p.media.find((m) => m.id === c.mediaId);
  for (const c of p.clips) {
    if (!c.transition || !canTransition(p, c)) continue;
    const d = Math.min(c.transition.duration, maxTransition(p, c));
    if (d < FRAME) continue;
    const prevId = previousClip(p, c)?.id;
    // With nothing before it (first clip, or after a gap) the clip simply animates in over its first `d` seconds.
    const t0 = prevId ? c.start - d / 2 : c.start;
    const t1 = t0 + d;
    const W = 1; // positions are fractions of the frame
    const type = c.transition.type;

    // Incoming clip: starts half a transition early.
    let b = out.get(c.id)!;
    if (prevId) b = extend(b, media(b), 'start', d / 2);
    switch (type) {
      case 'dissolve':
        b = overlay(b, 'opacity', t0, t1, fps, (x, v) => v * x);
        break;
      case 'black':
        b = overlay(b, 'opacity', t0, t1, fps, (x, v) => v * Math.max(0, 2 * x - 1));
        break;
      case 'slide-left':
      case 'push-left':
        b = overlay(b, 'x', t0, t1, fps, (x, v) => v + W * (1 - smooth(x)));
        break;
      case 'slide-right':
      case 'push-right':
        b = overlay(b, 'x', t0, t1, fps, (x, v) => v - W * (1 - smooth(x)));
        break;
      case 'slide-up':
        b = overlay(b, 'y', t0, t1, fps, (x, v) => v + (1 - smooth(x)));
        break;
      case 'slide-down':
        b = overlay(b, 'y', t0, t1, fps, (x, v) => v - (1 - smooth(x)));
        break;
      case 'tfs-whip-left':
        b = overlay(b, 'x', t0, t1, fps, (x, v) => v + W * (1 - whip(x)));
        break;
      case 'tfs-whip-right':
        b = overlay(b, 'x', t0, t1, fps, (x, v) => v - W * (1 - whip(x)));
        break;
      case 'tfs-zoom-through':
        b = overlay(overlay(b, 'scale', t0, t1, fps, (x, v) => v * (1.35 - 0.35 * smooth(x))), 'opacity', t0, t1, fps, (x, v) => v * step(0.4, 0.6, x));
        break;
      case 'tfs-spin':
        b = overlay(overlay(overlay(b, 'rotation', t0, t1, fps, (x, v) => v - 180 * (1 - smooth(step(0.5, 1, x)))), 'scale', t0, t1, fps, (x, v) => v * (0.3 + 0.7 * step(0.5, 1, x))), 'opacity', t0, t1, fps, (x, v) => (x < 0.5 ? 0 : v));
        break;
      case 'tfs-shake':
        b = overlay(overlay(b, 'opacity', t0, t1, fps, (x, v) => (x < 0.5 ? 0 : v)), 'x', t0, t1, fps, (x, v) => v + (x < 0.5 ? 0 : shake((x - 0.5) * 2)));
        break;
      case 'zoom-in':
        b = overlay(overlay(b, 'scale', t0, t1, fps, (x, v) => v * (0.6 + 0.4 * smooth(x))), 'opacity', t0, t1, fps, (x, v) => v * x);
        break;
      case 'zoom-out':
        b = overlay(overlay(b, 'scale', t0, t1, fps, (x, v) => v * (1.4 - 0.4 * smooth(x))), 'opacity', t0, t1, fps, (x, v) => v * x);
        break;
    }
    out.set(c.id, b);

    // Outgoing clip: plays on half a transition.
    if (!prevId) continue;
    let a = out.get(prevId)!;
    a = extend(a, media(a), 'end', d / 2);
    if (type === 'black') a = overlay(a, 'opacity', t0, t1, fps, (x, v) => v * Math.max(0, 1 - 2 * x));
    if (type === 'push-left') a = overlay(a, 'x', t0, t1, fps, (x, v) => v - W * smooth(x));
    if (type === 'push-right') a = overlay(a, 'x', t0, t1, fps, (x, v) => v + W * smooth(x));
    if (type === 'tfs-whip-left') a = overlay(a, 'x', t0, t1, fps, (x, v) => v - W * whip(x));
    if (type === 'tfs-whip-right') a = overlay(a, 'x', t0, t1, fps, (x, v) => v + W * whip(x));
    if (type === 'tfs-zoom-through') a = overlay(overlay(a, 'scale', t0, t1, fps, (x, v) => v * (1 + 0.8 * x * x)), 'opacity', t0, t1, fps, (x, v) => v * (1 - step(0.4, 0.6, x)));
    if (type === 'tfs-spin') a = overlay(overlay(overlay(a, 'rotation', t0, t1, fps, (x, v) => v + 180 * smooth(step(0, 0.5, x))), 'scale', t0, t1, fps, (x, v) => v * (1 - 0.7 * step(0, 0.5, x))), 'opacity', t0, t1, fps, (x, v) => (x < 0.5 ? v : 0));
    if (type === 'tfs-shake') a = overlay(a, 'x', t0, t1, fps, (x, v) => v + (x < 0.5 ? shake((0.5 - x) * 2) : 0));
    out.set(prevId, a);
  }
  return p.clips.map((c) => out.get(c.id)!);
}

/** Lengthen a clip by `by` timeline seconds at one end, noting how much has to be frozen frames. */
function extend(c: RenderClip, m: MediaItem | undefined, side: 'start' | 'end', by: number): RenderClip {
  const src = by * c.speed;
  if (side === 'start') {
    const inPoint = c.in - src;
    return { ...c, start: c.start - by, in: inPoint, padStart: Math.max(0, -inPoint) / c.speed };
  }
  const outPoint = c.out + src;
  const limit = m && m.kind === 'video' && m.duration > 0 ? m.duration : Infinity;
  return { ...c, out: outPoint, padEnd: Math.max(0, outPoint - limit) / c.speed };
}
