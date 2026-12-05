import { describe, expect, it } from 'vitest';
import { Clip, defaultTransform, newProject, Project } from './types';
import { applyCaptions, DEFAULT_CAPTIONS, groupWords, removeCaptions, soundClips, styleAllCaptions, timelineWords, toSrt, usedRanges, Word } from './captions';
import { toHinglish } from './hinglish';
import { addText } from './timeline';

describe('Hinglish', () => {
  it('writes Hindi the way people type it', () => {
    expect(toHinglish('क्या बात है')).toBe('kya baat hai');
    expect(toHinglish('मैं आज बहुत खुश हूँ')).toBe('main aaj bahut khush hoon');
    expect(toHinglish('समझ')).toBe('samajh');
    expect(toHinglish('करना')).toBe('karna');
    expect(toHinglish('बदलना')).toBe('badalna');
    expect(toHinglish('मित्र')).toBe('mitra');
    expect(toHinglish('ज़िंदगी')).toBe('zindagi');
    expect(toHinglish('ज्ञान')).toBe('gyaan');
    expect(toHinglish('पत्थर')).toBe('patthar');
    expect(toHinglish('दिल')).toBe('dil');
    expect(toHinglish('न')).toBe('na');
    expect(toHinglish('केदारनाथ')).toBe('kedarnath');
    expect(toHinglish('जवाब')).toBe('jawaab');
    expect(toHinglish('हवा')).toBe('hawa');
    expect(toHinglish('दिमाग')).toBe('dimaag');
  });
  it('keeps English words and numbers', () => {
    expect(toHinglish('ये video २०२६ में बना')).toBe('ye video 2026 mein bana');
    expect(toHinglish('सब्सक्राइब करो')).toBe('subscribe karo');
  });
});

const w = (t0: number, t1: number, text: string): Word => ({ t0, t1, text });

describe('caption grouping', () => {
  const o = { ...DEFAULT_CAPTIONS, lang: 'en' as const };
  it('puts a few words on screen at once and breaks at pauses and sentence ends', () => {
    const words = [w(0, 0.3, 'Hello'), w(0.3, 0.6, 'dosto,'), w(0.6, 0.9, 'aaj'), w(0.9, 1.2, 'hum'), w(1.2, 1.5, 'Kedarnath.'), w(1.6, 1.9, 'Chalo'), w(3, 3.3, 'shuru')];
    const g = groupWords(words, o);
    expect(g.map((x) => x.text)).toEqual(['Hello dosto aaj', 'hum Kedarnath', 'Chalo', 'shuru']);
    // No overlaps, no flicker between close captions.
    for (let i = 1; i < g.length; i++) expect(g[i].start).toBeGreaterThanOrEqual(g[i - 1].end - 1e-9);
    expect(g[0].end).toBeCloseTo(0.9);
    expect(g[2].end).toBeLessThan(3); // long pause: the caption goes away
  });
  it('respects the character limit and upper case', () => {
    const g = groupWords([w(0, 1, 'Incredible'), w(1, 2, 'transformation'), w(2, 3, 'today')], { ...o, upper: true });
    expect(g.map((x) => x.text)).toEqual(['INCREDIBLE', 'TRANSFORMATION TODAY']); // 10 + 1 + 14 > 20, 14 + 1 + 5 = 20 fits
  });
  it('converts Hindi to Hinglish', () => {
    expect(groupWords([w(0, 0.5, 'क्या'), w(0.5, 1, 'बात'), w(1, 1.5, 'है')], DEFAULT_CAPTIONS)[0].text).toBe('kya baat hai');
  });
});

function project(): Project {
  const p = newProject();
  const media = [
    { id: 'v', name: 'v', kind: 'video' as const, path: '/v.mp4', url: '', duration: 20, width: 1080, height: 1920, fps: 30, hasAudio: true },
    { id: 'a', name: 'a', kind: 'audio' as const, path: '/m.mp3', url: '', duration: 60, width: 0, height: 0, fps: 30, hasAudio: true },
  ];
  const clip = (id: string, over: Partial<Clip>): Clip => ({ id, trackId: 'tr_main', mediaId: 'v', start: 0, in: 0, out: 5, speed: 1, volume: 1, transform: defaultTransform(), ...over });
  return {
    ...p,
    media,
    clips: [
      clip('c1', { in: 10, out: 14 }), // timeline 0-4
      clip('c2', { start: 4, in: 2, out: 6, speed: 2 }), // timeline 4-6
      clip('off', { start: 6, in: 0, out: 2, disabled: true }),
      clip('mute', { start: 8, in: 0, out: 2, volume: 0 }),
    ],
  };
}

describe('captions on the timeline', () => {
  it('uses only clips that are heard, and only the part of the file in use', () => {
    const p = project();
    const clips = soundClips(p);
    expect(clips.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(usedRanges(clips).get('v')).toEqual({ from: 1.5, to: 14.5 });
  });
  it('places words at their timeline time (trim and speed)', () => {
    const p = project();
    const words = [w(1, 1.5, 'early'), w(3, 3.5, 'second'), w(11, 11.5, 'first'), w(20, 21, 'unused')];
    const t = timelineWords(soundClips(p), () => words);
    expect(t.map((x) => x.text)).toEqual(['first', 'second']);
    expect(t[0].t0).toBeCloseTo(1);
    expect(t[1].t0).toBeCloseTo(4.5); // (3 - 2) / 2 after the clip start at 4
    expect(t[1].t1).toBeCloseTo(4.75);
  });
  it('makes a Captions track, replaces old captions and leaves other text alone', () => {
    let p = project();
    p = addText(p, 0, 'Title').project;
    p = applyCaptions(p, [{ start: 0, end: 1, text: 'one' }, { start: 1, end: 2, text: 'two' }], 'bold');
    const track = p.tracks.find((t) => t.captions)!;
    expect(track.name).toBe('Captions');
    expect(p.clips.filter((c) => c.caption).map((c) => [c.trackId, c.text?.text, c.text?.stroke])).toEqual([[track.id, 'one', '#000000'], [track.id, 'two', '#000000']]);
    p = applyCaptions(p, [{ start: 0, end: 1, text: 'again' }], 'box');
    expect(p.clips.filter((c) => c.caption).map((c) => c.text?.text)).toEqual(['again']);
    expect(p.tracks.filter((t) => t.captions)).toHaveLength(1);
    expect(p.clips.some((c) => c.text?.text === 'Title' && !c.caption)).toBe(true);
    // New text never lands on the Captions track.
    const t2 = addText(p, 0.2, 'Second');
    expect(t2.project.clips.find((c) => c.id === t2.clipId)!.trackId).not.toBe(track.id);
    expect(toSrt(p)).toBe('1\n00:00:00,000 --> 00:00:01,000\nagain\n');
    const gone = removeCaptions(p);
    expect(gone.clips.some((c) => c.caption)).toBe(false);
    expect(gone.tracks.some((t) => t.captions)).toBe(false);
  });
  it('copies one caption\'s look to all of them, keeping their words', () => {
    let p = applyCaptions(project(), [{ start: 0, end: 1, text: 'one' }, { start: 1, end: 2, text: 'two' }], 'bold');
    const [a] = p.clips.filter((c) => c.caption);
    p = { ...p, clips: p.clips.map((c) => (c.id === a.id ? { ...c, text: { ...c.text!, color: '#ff0000', size: 0.08 }, transform: { ...c.transform, y: 0.1 } } : c)) };
    p = styleAllCaptions(p, a.id);
    const b = p.clips.filter((c) => c.caption)[1];
    expect([b.text?.text, b.text?.color, b.text?.size, b.transform.y]).toEqual(['two', '#ff0000', 0.08, 0.1]);
  });
});

describe('caption export', () => {
  it('draws the outline with FFmpeg borderw', async () => {
    const { buildExport } = await import('./export');
    let p = project();
    p = applyCaptions(p, [{ start: 0, end: 1, text: 'kya baat' }], 'bold');
    const job = buildExport(p, { width: 540, height: 960, fps: 30, codec: 'h264', quality: 18, audioKbps: 320, loudness: true });
    expect(job.filter).toMatch(/drawtext=[^;]*borderw=\d+:bordercolor=#000000/);
    expect(job.textFiles).toContain('kya baat');
  });
});
