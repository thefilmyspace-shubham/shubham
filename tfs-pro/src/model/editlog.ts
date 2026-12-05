// Editing notes for Auto Edit (a later phase): how each project was cut, per client.
// Nothing leaves the computer; this only records the finished timeline's shape and which
// tools were used, so there is months of data by the time Auto Edit learns a client's style.
import { Project } from './types';

export interface StyleSummary {
  aspect: string;
  fps: number;
  duration: number;
  mainClips: number;
  /** Shot lengths on the main track, in seconds. */
  avgShot: number;
  medianShot: number;
  overlays: number;
  audioClips: number;
  textClips: number;
  fonts: string[];
  transitions: Record<string, number>;
  speedChanged: number;
  keyframed: number;
  markers: number;
  mediaFiles: number;
}

export interface EditLog {
  version: 1;
  projectId: string;
  clientId: string | null;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** How many times each tool was used while editing this project. */
  actions: Record<string, number>;
  /** Minutes the project was open with edits happening. */
  editMinutes: number;
  summary: StyleSummary;
}

export function styleSummary(p: Project): StyleSummary {
  const main = p.tracks.find((t) => t.main)?.id;
  const len = (c: Project['clips'][number]) => (c.out - c.in) / c.speed;
  const shots = p.clips.filter((c) => c.trackId === main).map(len).sort((a, b) => a - b);
  const mid = shots.length ? (shots.length % 2 ? shots[(shots.length - 1) / 2] : (shots[shots.length / 2 - 1] + shots[shots.length / 2]) / 2) : 0;
  const kindOf = (c: Project['clips'][number]) => (c.text ? 'text' : p.media.find((m) => m.id === c.mediaId)?.kind ?? 'video');
  const transitions: Record<string, number> = {};
  for (const c of p.clips) if (c.transition) transitions[c.transition.type] = (transitions[c.transition.type] ?? 0) + 1;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    aspect: p.aspect,
    fps: p.fps,
    duration: round(p.clips.reduce((m, c) => Math.max(m, c.start + len(c)), 0)),
    mainClips: shots.length,
    avgShot: round(shots.length ? shots.reduce((a, b) => a + b, 0) / shots.length : 0),
    medianShot: round(mid),
    overlays: p.clips.filter((c) => c.trackId !== main && !c.text && kindOf(c) !== 'audio').length,
    audioClips: p.clips.filter((c) => kindOf(c) === 'audio' || p.tracks.find((t) => t.id === c.trackId)?.kind === 'audio').length,
    textClips: p.clips.filter((c) => c.text).length,
    fonts: [...new Set(p.clips.map((c) => c.text?.font).filter((f): f is string => !!f))],
    transitions,
    speedChanged: p.clips.filter((c) => c.speed !== 1).length,
    keyframed: p.clips.filter((c) => c.keyframes && Object.values(c.keyframes).some((k) => k && k.length)).length,
    markers: p.markers.length,
    mediaFiles: new Set(p.clips.map((c) => c.mediaId).filter(Boolean)).size,
  };
}

export function updateLog(old: EditLog | null, p: Project, clientId: string | null, actions: Record<string, number>, minutes: number): EditLog {
  const merged = { ...(old?.actions ?? {}) };
  for (const [k, v] of Object.entries(actions)) merged[k] = (merged[k] ?? 0) + v;
  return {
    version: 1,
    projectId: p.id,
    clientId,
    name: p.name,
    createdAt: old?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    actions: merged,
    editMinutes: Math.round(((old?.editMinutes ?? 0) + minutes) * 10) / 10,
    summary: styleSummary(p),
  };
}
