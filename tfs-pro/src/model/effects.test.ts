import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClipEffect, MediaItem, newProject } from './types';
import { addMedia } from './timeline';
import { EFFECTS, fxFrame, NO_FX, setEffect } from './effects';
import { ffOut, hasFfmpeg, luma, render, S } from './testkit';

describe('effects model', () => {
  it('no effects draws nothing extra', () => {
    expect(fxFrame(undefined, 1)).toEqual(NO_FX);
    expect(fxFrame([{ id: 'blur', amount: 0 }], 1)).toEqual(NO_FX);
  });
  it('moving effects change over time, fixed ones do not', () => {
    const shake: ClipEffect[] = [{ id: 'shake', amount: 0.8 }];
    expect(fxFrame(shake, 0.1).shake[0]).not.toBeCloseTo(fxFrame(shake, 0.37).shake[0], 4);
    const blur: ClipEffect[] = [{ id: 'blur', amount: 0.5 }];
    expect(fxFrame(blur, 0.1)).toEqual(fxFrame(blur, 2));
    // Flash: bright right at each pulse, faded just before the next.
    const flash: ClipEffect[] = [{ id: 'flash', amount: 1 }];
    expect(fxFrame(flash, 0).bright).toBeCloseTo(0.5, 3);
    expect(fxFrame(flash, 0.59).bright).toBeLessThan(0.01);
    expect(fxFrame(flash, 0.6).bright).toBeCloseTo(0.5, 3);
  });
  it('setEffect adds, changes and removes', () => {
    let l = setEffect(undefined, 'glitch', {});
    expect(l).toEqual([{ id: 'glitch', amount: 0.6 }]);
    l = setEffect(l, 'glitch', { amount: 0.2 });
    expect(l![0].amount).toBe(0.2);
    expect(setEffect(l, 'glitch', null)).toBeUndefined();
  });
});

describe.skipIf(!hasFfmpeg)('ffmpeg effects', () => {
  const clipWith = async (effects: ClipEffect[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-fx-'));
    const file = join(dir, 'src.mp4');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=540x960:r=30:d=2', '-pix_fmt', 'yuv420p', file]);
    const media: MediaItem[] = [{ id: 'v', name: 'v', kind: 'video', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, effects })) };
    return { dir, ...(await render(p, dir)) };
  };

  it('every effect together renders', async () => {
    const all = EFFECTS.map((e) => ({ id: e.id, amount: e.amount }));
    const { job, out } = await clipWith(all);
    expect(job.filter).toContain('rgbashift@');
    expect(job.filter).toContain('blend=all_mode=screen');
    expect(job.textFiles.length).toBeGreaterThan(0);
    const dur = Number((await ffOut(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], 'ffprobe')).toString());
    expect(dur).toBeGreaterThan(1.9);
  }, 120000);

  it('vignette darkens the corners, flash brightens the pulse frame', async () => {
    const plain = await clipWith([]);
    const vig = await clipWith([{ id: 'vignette', amount: 1 }]);
    const corner = 'crop=60:60:0:0,';
    expect(await luma(vig.out, 0.5, corner)).toBeLessThan((await luma(plain.out, 0.5, corner)) - 15);
    const flash = await clipWith([{ id: 'flash', amount: 1 }]);
    expect(await luma(flash.out, 0.6)).toBeGreaterThan((await luma(plain.out, 0.6)) + 30);
  }, 120000);
});
