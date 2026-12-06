import { describe, expect, it } from 'vitest';
import { applySpelling, estimateSeconds, preExportChecks, SAFE } from './precheck';
import { fillCaption } from '../lib/sendPrefs';
import { newProject } from './types';
import { addText } from './timeline';

describe('pre-export check', () => {
  it('fixes text outside the safe zone, hidden tracks and markers', () => {
    let p = addText(newProject(), 0, 'Diwali sale').project;
    p = { ...p, clips: p.clips.map((c) => ({ ...c, transform: { ...c.transform, y: 0.45 } })), markers: [{ id: 'm', time: 1, color: 'red', label: 'B-roll yahan' }] };
    p = { ...p, tracks: p.tracks.map((t) => (t.kind === 'text' ? { ...t, hidden: true } : t)) };
    const checks = preExportChecks(p);
    expect(checks.map((c) => c.id)).toEqual(['markers', 'safe', 'hidden']);
    expect(checks[0].text).toContain('B-roll yahan');
    const fixed = checks.reduce((q, c) => (c.fix ? c.fix(q) : q), p);
    expect(fixed.clips[0].transform.y).toBe(SAFE.bottom);
    expect(fixed.tracks.every((t) => !t.hidden)).toBe(true);
    expect(fixed.markers).toEqual([]);
    expect(preExportChecks(fixed).map((c) => c.id)).toEqual(['ok']);
  });
  it('applies spelling suggestions at the right place', () => {
    let p = addText(newProject(), 0, 'Recieve the gift, recieve it').project;
    const id = p.clips[0].id;
    p = applySpelling(p, [
      { clipId: id, word: 'Recieve', start: 0, end: 7, suggestions: ['Receive'] },
      { clipId: id, word: 'recieve', start: 18, end: 25, suggestions: ['receive'] },
    ]);
    expect(p.clips[0].text!.text).toBe('Receive the gift, receive it');
  });
  it('estimates longer for 4K than 1080p', () => {
    const p = newProject();
    expect(estimateSeconds(p, 'h264', 2160, 3840, 30, 15, {})).toBeGreaterThan(estimateSeconds(p, 'h264', 1080, 1920, 30, 15, {}) * 3);
  });
  it('fills the Telegram caption template', () => {
    expect(fillCaption('{client} – {project} – v{version} – {editor}', { client: 'Client X', project: 'Diwali Reel 03', version: 4, editor: 'Muskan' })).toBe('Client X – Diwali Reel 03 – v4 – Muskan');
    expect(fillCaption('{client} – {project} – v{version} – {editor}', { project: 'Reel', version: 1 })).toBe('Reel – v1');
  });
});

describe('team review check', () => {
  it('warns until the project is approved', async () => {
    const { moveReview } = await import('./review');
    const { newProject } = await import('./types');
    const p = newProject('x');
    expect(preExportChecks(p).some((c) => c.id === 'review')).toBe(false);
    const sent = moveReview(p, 'editor', 'M', 'review', '');
    expect(preExportChecks(sent).find((c) => c.id === 'review')?.ok).toBe(false);
    expect(preExportChecks(moveReview(sent, 'admin', 'S', 'approved', '')).some((c) => c.id === 'review')).toBe(false);
  });
});
