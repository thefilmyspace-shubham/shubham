import { describe, expect, it } from 'vitest';
import { MediaItem, newProject, TransitionType } from './types';
import { addMedia, clipEnd } from './timeline';
import { valueAt } from './keyframes';
import { maxTransition, previousClip, renderClips, TRANSITIONS } from './transitions';

const S = { magnet: true, snapping: true, linkage: true };
const vid = (id: string, duration: number): MediaItem => ({ id, name: id, kind: 'video', path: `/${id}.mp4`, url: '', duration, width: 1080, height: 1920, fps: 30, hasAudio: true });

function twoClips(type: TransitionType = 'dissolve', d = 1) {
  const a = vid('a', 10);
  const b = vid('b', 10);
  let p = { ...newProject(), media: [a, b] };
  const ra = addMedia(p, a, 0, S);
  const rb = addMedia(ra.project, b, 10, S);
  p = rb.project;
  // A uses 2..6 of its file (4 s), B uses 0..5.
  p = { ...p, clips: p.clips.map((c) => (c.id === ra.clipId ? { ...c, in: 2, out: 6 } : c.id === rb.clipId ? { ...c, start: 4, in: 0, out: 5, transition: { type, duration: d } } : c)) };
  return { p, A: ra.clipId, B: rb.clipId };
}

describe('transitions', () => {
  it('finds the clip before and limits the length', () => {
    const { p, A, B } = twoClips();
    const b = p.clips.find((c) => c.id === B)!;
    expect(previousClip(p, b)?.id).toBe(A);
    expect(maxTransition(p, b)).toBe(2);
  });

  it('dissolve: B starts half early and fades in, A plays on half', () => {
    const { p, A, B } = twoClips('dissolve', 1);
    const r = renderClips(p);
    const a = r.find((c) => c.id === A)!;
    const b = r.find((c) => c.id === B)!;
    expect(clipEnd(a)).toBeCloseTo(4.5);
    expect(a.out).toBeCloseTo(6.5);
    expect(a.padEnd).toBe(0);
    expect(b.start).toBeCloseTo(3.5);
    expect(b.padStart).toBeCloseTo(0.5); // B's file has no frames before 0
    expect(valueAt(b, 'opacity', 3.5)).toBeCloseTo(0);
    expect(valueAt(b, 'opacity', 4)).toBeCloseTo(0.5, 1);
    expect(valueAt(b, 'opacity', 4.5)).toBeCloseTo(1);
    expect(valueAt(b, 'opacity', 7)).toBe(1);
    // The project itself is untouched.
    expect(p.clips.find((c) => c.id === B)!.start).toBe(4);
  });

  it('black fade: A goes dark first, then B comes up', () => {
    const { p, A, B } = twoClips('black', 1);
    const r = renderClips(p);
    const a = r.find((c) => c.id === A)!;
    const b = r.find((c) => c.id === B)!;
    expect(valueAt(a, 'opacity', 3.5)).toBeCloseTo(1);
    expect(valueAt(a, 'opacity', 4)).toBeCloseTo(0, 1);
    expect(valueAt(b, 'opacity', 4)).toBeCloseTo(0, 1);
    expect(valueAt(b, 'opacity', 4.5)).toBeCloseTo(1);
  });

  it('push: A leaves to the left while B comes in from the right', () => {
    const { p, A, B } = twoClips('push-left', 1);
    const r = renderClips(p);
    expect(valueAt(r.find((c) => c.id === B)!, 'x', 3.5)).toBeCloseTo(1);
    expect(valueAt(r.find((c) => c.id === B)!, 'x', 4.5)).toBeCloseTo(0);
    expect(valueAt(r.find((c) => c.id === A)!, 'x', 4.5)).toBeCloseTo(-1);
  });

  it('pads the end when the outgoing file has no frames left', () => {
    const { p, A } = twoClips('dissolve', 1);
    const q = { ...p, clips: p.clips.map((c) => (c.id === A ? { ...c, in: 6, out: 10 } : c)) };
    expect(renderClips(q).find((c) => c.id === A)!.padEnd).toBeCloseTo(0.5);
  });

  it('TFS presets: A is seen before the cut, B after it, and the move ends where the clip rests', () => {
    for (const t of TRANSITIONS.filter((x) => x.tfs)) {
      const { p, A, B } = twoClips(t.type, 0.6);
      const r = renderClips(p);
      const a = r.find((c) => c.id === A)!;
      const b = r.find((c) => c.id === B)!;
      // Transition runs 3.7 .. 4.3.
      expect(valueAt(a, 'opacity', 3.72), t.type).toBeGreaterThan(0.5);
      expect(valueAt(b, 'opacity', 4.29), t.type).toBeGreaterThan(0.9);
      for (const prop of ['x', 'scale', 'rotation'] as const) expect(valueAt(b, prop, 4.35), `${t.type} ${prop}`).toBeCloseTo(prop === 'scale' ? 1 : 0, 2);
    }
    // Whip: at the cut both are half way across.
    const { p, A, B } = twoClips('tfs-whip-left', 0.6);
    const r = renderClips(p);
    expect(valueAt(r.find((c) => c.id === A)!, 'x', 4)).toBeCloseTo(-0.5, 2);
    expect(valueAt(r.find((c) => c.id === B)!, 'x', 4)).toBeCloseTo(0.5, 2);
  });
});
