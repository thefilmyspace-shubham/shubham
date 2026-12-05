import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activeWord, estimateMeasure, isLit, layoutWords, wordStarts } from './karaoke';
import { applyCaptions, groupWords, DEFAULT_CAPTIONS, PLACE_Y } from './captions';
import { Clip, newProject } from './types';
import { addText } from './timeline';
import { ffOut, hasFfmpeg, render } from './testkit';

describe('karaoke model', () => {
  it('word times come from the captions, or spread evenly', () => {
    const words = [
      { t0: 1, t1: 1.3, text: 'kya' },
      { t0: 1.4, t1: 1.7, text: 'baat' },
      { t0: 1.8, t1: 2.2, text: 'hai' },
    ];
    const g = groupWords(words, DEFAULT_CAPTIONS);
    expect(g[0].times).toEqual([1, 1.4, 1.8]);
    const p = applyCaptions(newProject(), g, 'desi', '', 'center', { mode: 'highlight', color: '#FFD25E' });
    const c = p.clips[0];
    expect(c.wordTimes!.map((t) => +t.toFixed(3))).toEqual([0, 0.4, 0.8]);
    expect(c.transform.y).toBe(PLACE_Y.center);
    expect(c.text!.karaoke!.mode).toBe('highlight');
    // Text edited to four words: even spread.
    const edited: Clip = { ...c, text: { ...c.text!, text: 'kya baat hai yaar' } };
    expect(wordStarts(edited)).toHaveLength(4);
  });
  it('lights the spoken word (highlight) or all spoken words (fill)', () => {
    const st = [0, 0.4, 0.8];
    expect(activeWord(st, 0.5)).toBe(1);
    expect(activeWord(st, -0.1)).toBe(-1);
    expect([0, 1, 2].map((i) => isLit('highlight', i, 1))).toEqual([false, true, false]);
    expect([0, 1, 2].map((i) => isLit('fill', i, 1))).toEqual([true, true, false]);
  });
  it('lays words out centred, one baseline per line', () => {
    const b = layoutWords(['ab cd'], 'x', false, 100, estimateMeasure);
    expect(b).toHaveLength(2);
    expect(b[0].x).toBeCloseTo(-(b[1].x + b[1].w), 5);
    expect(b[0].baseline).toBe(b[1].baseline);
  });
});

describe.skipIf(!hasFfmpeg)('ffmpeg karaoke', () => {
  it('draws the spoken word in the highlight colour', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-kara-'));
    let p = newProject();
    const r = addText(p, 0, 'AAA BBB CCC');
    p = r.project;
    p = {
      ...p,
      clips: p.clips.map((c) => ({
        ...c,
        out: 3,
        wordTimes: [0, 1, 2],
        text: { ...c.text!, size: 0.06, color: '#ffffff', stroke: null, karaoke: { mode: 'highlight' as const, color: '#ff0000' } },
      })),
    };
    const { out } = await render(p, dir);
    // Red pixels in the left / middle / right third of the text row at each moment.
    const redIn = async (at: number) => {
      const raw = await ffOut(['-loglevel', 'error', '-ss', String(at), '-i', out, '-frames:v', '1', '-vf', 'crop=iw:80:0:(ih-80)/2', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      const w = raw.length / 3 / 80;
      let sum = 0, n = 0, white = 0;
      for (let i = 0; i < raw.length; i += 3) {
        if (raw[i] > 180 && raw[i + 1] < 80 && raw[i + 2] < 80) {
          sum += (i / 3) % w;
          n++;
        } else if (raw[i] > 200 && raw[i + 1] > 200 && raw[i + 2] > 200) white++;
      }
      return { x: n ? sum / n / w : -1, n, white };
    };
    const [a, b, c] = [await redIn(0.5), await redIn(1.5), await redIn(2.5)];
    // The lit word moves left → middle → right; the other two stay white.
    expect(a.n).toBeGreaterThan(50);
    expect(a.x).toBeLessThan(0.4);
    expect(b.x).toBeGreaterThan(0.4);
    expect(b.x).toBeLessThan(0.6);
    expect(c.x).toBeGreaterThan(0.6);
    expect(Math.abs(a.n - b.n) / a.n).toBeLessThan(0.3);
    expect(a.white).toBeGreaterThan(a.n);
  }, 120000);
});
