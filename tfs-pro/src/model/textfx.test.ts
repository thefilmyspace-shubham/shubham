import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN_TEXT_PRESETS, cleanFx, fxTiming, layoutUnits, orderRank, parsePresetFile, presetFile, unitCount, unitState } from './textfx';
import { estimateMeasure } from './karaoke';
import { newProject, TextFx } from './types';
import { addText } from './timeline';
import { ffOut, hasFfmpeg, render } from './testkit';

const rise: TextFx = { unit: 'letter', stagger: 0.1, order: 'forward', in: { d: 0.2, opacity: 0, dx: 0, dy: 0.5, scale: 1, ease: 'out' } };

describe('text preset builder model', () => {
  it('splits text into letters, words and lines in the same order as the preview', () => {
    const lines = ['ab cd', 'ef'];
    const L = layoutUnits(lines, 'letter', 'x', false, 100, estimateMeasure);
    expect(L.map((b) => b.text).join('')).toBe('abcdef');
    expect(L[1].x).toBeGreaterThan(L[0].x);
    expect(layoutUnits(lines, 'word', 'x', false, 100, estimateMeasure)).toHaveLength(3);
    const lines2 = layoutUnits(lines, 'line', 'x', false, 100, estimateMeasure);
    expect(lines2.map((b) => b.text)).toEqual(['ab cd', 'ef']);
    expect(unitCount('ab cd\nef', 'letter')).toBe(6);
    expect(unitCount('ab cd\nef', 'word')).toBe(3);
    expect(unitCount('ab cd\nef', 'line')).toBe(2);
  });
  it('staggers pieces in order and squeezes a short clip', () => {
    expect(orderRank('reverse', 3)).toEqual([2, 1, 0]);
    expect(orderRank('center', 5)).toEqual([2, 1, 0, 1, 2]);
    expect([...orderRank('random', 6)].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const tm = fxTiming(rise, 3, 5);
    expect(tm.inAt).toEqual([0, 0.1, 0.2]);
    // Piece 2 has not started at 0.15; piece 0 is done.
    expect(unitState(rise, tm, 2, 0.15).opacity).toBe(0);
    expect(unitState(rise, tm, 0, 0.25)).toEqual({ opacity: 1, dx: 0, dy: 0, scale: 1, rot: 0 });
    const both: TextFx = { ...rise, out: { ...rise.in!, ease: 'in' } };
    const short = fxTiming(both, 3, 0.4);
    expect(Math.max(...short.outAt) + short.dOut).toBeCloseTo(0.4, 6);
    expect(short.inAt[2] + short.dIn).toBeLessThanOrEqual(Math.min(...short.outAt) + 1e-9);
  });
  it('saves and reads .tfspreset files, checking every value', () => {
    const file = presetFile([{ id: 'a', name: 'Title X', category: 'Client', fx: rise }]);
    const back = parsePresetFile(file);
    expect(back[0].name).toBe('Title X');
    expect(back[0].fx).toEqual(rise);
    expect(cleanFx({ unit: 'nope', stagger: 99, in: { d: -1, opacity: 4, ease: 'zzz' } })).toEqual({
      unit: 'letter', stagger: 2, order: 'forward', in: { d: 0.01, opacity: 1, dx: 0, dy: 0, scale: 1, ease: 'out' },
    });
    expect(() => parsePresetFile('{"kind":"other"}')).toThrow();
    expect(() => parsePresetFile('not json')).toThrow();
    for (const p of BUILTIN_TEXT_PRESETS) expect(cleanFx(p.fx)).toEqual(p.fx);
  });
});

describe.skipIf(!hasFfmpeg)('ffmpeg letter animation', () => {
  it('draws words one after another, like the preview', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-tfx-'));
    let p = newProject();
    p = addText(p, 0, 'AAA BBB').project;
    const fx: TextFx = { unit: 'word', stagger: 1, order: 'forward', in: { d: 0.01, opacity: 0, dx: 0, dy: 0, scale: 1, ease: 'linear' } };
    p = { ...p, clips: p.clips.map((c) => ({ ...c, out: 3, text: { ...c.text!, size: 0.06, color: '#ffffff', stroke: null, fx } })) };
    const { out } = await render(p, dir);
    const white = async (at: number) => {
      const raw = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', out, '-frames:v', '1', '-vf', 'crop=iw:80:0:(ih-80)/2', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
      const w = raw.length / 80;
      let sum = 0, n = 0;
      for (let i = 0; i < raw.length; i++) if (raw[i] > 180) { sum += i % w; n++; }
      return { n, x: n ? sum / n / w : -1 };
    };
    const [a, b] = [await white(0.5), await white(2)];
    // First only the left word, then both (centred).
    expect(a.n).toBeGreaterThan(30);
    expect(a.x).toBeLessThan(0.5);
    expect(b.n).toBeGreaterThan(a.n * 1.6);
    expect(Math.abs(b.x - 0.5)).toBeLessThan(0.05);
  }, 120000);
  it('grows letters with an animated font size', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-tfx2-'));
    let p = newProject();
    p = addText(p, 0, 'OOO').project;
    const fx: TextFx = { unit: 'letter', stagger: 0, order: 'forward', in: { d: 2, opacity: 1, dx: 0, dy: 0, scale: 0.3, ease: 'linear' } };
    p = { ...p, clips: p.clips.map((c) => ({ ...c, out: 3, text: { ...c.text!, size: 0.08, color: '#ffffff', stroke: null, fx } })) };
    const { out } = await render(p, dir);
    const count = async (at: number) => {
      const raw = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
      return raw.reduce((k, v) => k + (v > 180 ? 1 : 0), 0);
    };
    const [s, m, e] = [await count(0.1), await count(1), await count(2.5)];
    expect(s).toBeGreaterThan(0);
    expect(m).toBeGreaterThan(s * 1.5);
    expect(e).toBeGreaterThan(m * 1.3);
  }, 120000);
  it('works on rotated text with a box and outline', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-tfx3-'));
    let p = newProject();
    p = addText(p, 0, 'Hey yaar').project;
    const fx = BUILTIN_TEXT_PRESETS.find((x) => x.id === 'scatter')!.fx;
    p = { ...p, clips: p.clips.map((c) => ({ ...c, out: 3, transform: { ...c.transform, rotation: 12 }, text: { ...c.text!, size: 0.07, color: '#ffffff', stroke: '#000000', background: '#ff000080', fx } })) };
    const { out } = await render(p, dir);
    const raw = await ffOut(['-loglevel', 'error', '-ss', '1.5', '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    expect(raw.reduce((k, v) => k + (v > 180 ? 1 : 0), 0)).toBeGreaterThan(50);
  }, 120000);
  it('turns each piece (letter rotate) in the export too', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-tfx4-'));
    let p = newProject();
    p = addText(p, 0, '————').project;
    // A long bar that starts standing up (90°) and lies down by 1.5 s.
    const fx: TextFx = { unit: 'line', stagger: 0, order: 'forward', in: { d: 1.5, opacity: 1, dx: 0, dy: 0, scale: 1, rot: 90, ease: 'linear' } };
    p = { ...p, clips: p.clips.map((c) => ({ ...c, out: 3, text: { ...c.text!, size: 0.05, color: '#ffffff', stroke: null, fx } })) };
    const { job, out } = await render(p, dir);
    expect(job.filter).toContain('rotate=a=');
    // White pixels in a tall thin strip and a wide thin strip through the middle of the frame.
    const lit = async (at: number, crop: string) => {
      const raw = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', out, '-frames:v', '1', '-vf', crop, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
      return raw.reduce((k, v) => k + (v > 150 ? 1 : 0), 0);
    };
    const tall = 'crop=60:400:240:280', wide = 'crop=400:60:70:450';
    const [t0, w0, t1, w1] = [await lit(0.02, tall), await lit(0.02, wide), await lit(2.5, tall), await lit(2.5, wide)];
    expect(t0).toBeGreaterThan(w0 * 2);
    expect(w1).toBeGreaterThan(t1 * 2);
  }, 120000);
});
