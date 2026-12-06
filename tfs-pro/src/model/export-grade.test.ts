import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ColorGrade, MediaItem, newProject } from './types';
import { addMedia } from './timeline';
import { buildExport, MaskPainter } from './export';

import { gradePixel, Lut, NEUTRAL, NEUTRAL_WHEELS, newNode, parseCube, qualifierFor } from './color';
import { CURVE_PRESETS, srcAt } from './speedcurve';
import { Clip } from './types';

import { ff, ffOut, hasFfmpeg, luma, probeJson, render, S, settings } from './testkit';

describe.skipIf(!hasFfmpeg)('ffmpeg colour grade', () => {
  /** A flat-colour clip, graded, and the RGB the export gives back. */
  const graded = async (rgb: [number, number, number], grade: ColorGrade, luts: Record<string, Lut> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-col-'));
    const file = join(dir, 'c.png');
    const hex = rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x${hex}:s=540x960`, '-frames:v', '1', file]);
    const media: MediaItem[] = [{ id: 'c', name: 'c', kind: 'image', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, color: grade })) };
    const job = buildExport(p, { ...settings, codec: 'ffv1' }, luts);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.lutFiles.forEach((txt, i) => writeFileSync(join(dir, `l${i}.cube`), txt));
    const out = join(dir, `out.${job.extension}`);
    const run = await ff(['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], dir);
    expect(run.stderr).toBe('');
    expect(job.lutFiles.length).toBe(1);
    return [...(await ffOut(['-loglevel', 'error', '-ss', '0.5', '-i', out, '-frames:v', '1', '-vf', 'crop=64:64,scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']))].map((v) => v / 255);
  };
  it('export colours match the preview maths (exposure, warmth, saturation)', async () => {
    const grade: ColorGrade = { ...NEUTRAL, exposure: 0.6, temperature: 0.4, saturation: 0.3, contrast: 0.1 };
    const src: [number, number, number] = [0.45, 0.4, 0.35];
    const want = gradePixel(grade, undefined, ...src);
    const got = await graded(src, grade);
    for (let i = 0; i < 3; i++) expect(Math.abs(got[i] - want[i])).toBeLessThan(0.035);
    expect(got[0]).toBeGreaterThan(src[0] + 0.1);
  }, 60000);
  it('Color page grade (wheels, curves, qualifier, node, match) exports like the preview maths', async () => {
    const grade: ColorGrade = {
      ...NEUTRAL,
      wheels: { ...NEUTRAL_WHEELS, gain: { x: -0.3, y: 0.4, m: 0.1 }, lift: { x: 0.2, y: -0.1, m: 0.05 } },
      curves: { y: [[0, 0], [0.3, 0.25], [0.7, 0.78], [1, 1]], hueSat: [[0.1, 0.8], [0.6, 0.5]] },
      qual: { ...qualifierFor(0.8, 0.45, 0.2), satAdj: 0.4, hueShift: 0.02, expAdj: 0.2 },
      match: { ref: 'r', from: { m: [50, 0, 0], s: [20, 10, 10] }, to: { m: [55, 6, 12], s: [22, 12, 14] }, strength: 0.6, skin: true },
      nodes: [{ ...newNode('Look'), contrast: 0.1, saturation: -0.1 }],
    };
    for (const src of [[0.8, 0.45, 0.2], [0.3, 0.5, 0.7]] as [number, number, number][]) {
      const want = gradePixel(grade, undefined, ...src);
      const got = await graded(src, grade);
      for (let i = 0; i < 3; i++) expect(Math.abs(got[i] - want[i])).toBeLessThan(0.04);
    }
  }, 60000);
  it('applies the user LUT', async () => {
    const inv = parseCube('LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0\n');
    const got = await graded([0.8, 0.2, 0.2], { ...NEUTRAL, lut: { path: 'inv.cube', name: 'inv', amount: 1 } }, { 'inv.cube': inv });
    expect(got[0]).toBeLessThan(0.3);
    expect(got[1]).toBeGreaterThan(0.7);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg speed curve', () => {
  /** A clip whose brightness tells its own time (60 per second) and a tone, with a speed curve. */
  const build = async (smooth?: Clip['smooth'], d = 4, size = '320x568') => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-cv-'));
    const file = join(dir, 'ramp.mp4');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${size}:r=30:d=${d},format=gray,geq=lum='T*60'`, '-f', 'lavfi', '-i', `sine=f=440:d=${d}`, '-shortest', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
    const media: MediaItem[] = [{ id: 'r', name: 'r', kind: 'video', path: file, url: '', duration: d, width: Number(size.split('x')[0]), height: Number(size.split('x')[1]), fps: 30, hasAudio: true }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const hero = CURVE_PRESETS.find((c) => c.name === 'Hero')!;
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, curve: hero, smooth })) };
    return { dir, p, clip: p.clips.find((c) => c.mediaId === 'r')! };
  };
  it('picture follows the curve and the sound keeps the length', async () => {
    const { dir, p, clip } = await build();
    const { out } = await render(p, dir);
    for (const T of [0.3, 1.2, 2.0, 2.6, 3.6]) {
      const want = srcAt(clip, T) * 60;
      expect(Math.abs(await luma(out, T, 'crop=32:32,') - want)).toBeLessThan(12);
    }
    const probe = await probeJson(['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', out]);
    const audio = probe.streams.find((x: { codec_type: string }) => x.codec_type === 'audio');
    expect(Math.abs(Number(audio.duration) - 4)).toBeLessThan(0.1);
  }, 60000);
  it('smooth slow-mo (blend and optical flow) export without errors', async () => {
    for (const smooth of ['blend', 'flow'] as const) {
      // Small and short: optical flow is slow and blocks the test worker.
      const { dir, p } = await build(smooth, 1.5, '96x170');
      const { job } = await render(p, dir);
      expect(job.filter).toContain(smooth === 'flow' ? 'minterpolate' : 'framerate=');
    }
  }, 120000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg mask', () => {
  // The app draws masks on a canvas; here FFmpeg draws the same ellipse so the test runs in Node.
  const painter: MaskPainter = (m, w, h) => {
    const rx = (m.w * w) / 2, ry = (m.h * h) / 2;
    const inside = `lte(pow((X-${w / 2})/${rx},2)+pow((Y-${h / 2})/${ry},2),1)`;
    const lum = m.invert ? `255*(1-${inside})` : `255*${inside}`;
    return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:d=0.04,format=gray,geq=lum='${lum}'`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']).toString('base64');
  };
  const run = async (invert: boolean) => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-mask-'));
    const file = join(dir, 'w.mp4');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=540x960:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    const media: MediaItem[] = [{ id: 'w', name: 'w', kind: 'video', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const mask = { shape: 'circle' as const, x: 0, y: 0, w: 0.5, h: 0.5 * (9 / 16), rotation: 0, feather: 0, round: 0, invert };
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, mask, transform: { ...c.transform, flip: true } })) };
    const job = buildExport(p, settings, {}, painter);
    expect(job.maskFiles.length).toBe(1);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.maskFiles.forEach((b64, i) => writeFileSync(join(dir, `m${i}.png`), Buffer.from(b64, 'base64')));
    const out = join(dir, `out.${job.extension}`);
    const res = await ff(['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], dir);
    expect(res.stderr).toBe('');
    const probe = await probeJson(['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', out]);
    expect(Math.abs(Number(probe.format.duration) - 2)).toBeLessThan(0.1);
    return { centre: await luma(out, 1.5, 'crop=20:20,'), corner: await luma(out, 1.5, 'crop=20:20:0:0,') };
  };
  it('shows the clip only inside the shape, to the end of the clip', async () => {
    const { centre, corner } = await run(false);
    expect(centre).toBeGreaterThan(230);
    expect(corner).toBeLessThan(20);
  }, 60000);
  it('invert hides the inside', async () => {
    const { centre, corner } = await run(true);
    expect(centre).toBeLessThan(20);
    expect(corner).toBeGreaterThan(230);
  }, 60000);
});


describe.skipIf(!hasFfmpeg)('ffmpeg power window', () => {
  const painter: MaskPainter = (m, w, h) => {
    const rx = (m.w * w) / 2, ry = (m.h * h) / 2;
    const inside = `lte(pow((X-${w / 2})/${rx},2)+pow((Y-${h / 2})/${ry},2),1)`;
    return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:d=0.04,format=gray,geq=lum='255*${inside}'`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']).toString('base64');
  };
  it('grades only inside the window; the rest keeps the other nodes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-win-'));
    const file = join(dir, 'g.png');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x606060:s=540x960', '-frames:v', '1', file]);
    const media: MediaItem[] = [{ id: 'g', name: 'g', kind: 'image', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const window = { shape: 'circle' as const, x: 0, y: 0, w: 0.5, h: 0.5 * (9 / 16), rotation: 0, feather: 0, round: 0, invert: false };
    // Node 1 darkens everything a little; node 2 (with the window) brightens only the face area.
    const grade: ColorGrade = { ...NEUTRAL, exposure: -0.3, nodes: [{ ...newNode('Face'), exposure: 1.2, window }] };
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, color: grade })) };
    const job = buildExport(p, { ...settings, codec: 'ffv1' }, {}, painter);
    expect(job.lutFiles.length).toBe(2);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.lutFiles.forEach((txt, i) => writeFileSync(join(dir, `l${i}.cube`), txt));
    job.maskFiles.forEach((b64, i) => writeFileSync(join(dir, `m${i}.png`), Buffer.from(b64, 'base64')));
    const out = join(dir, `out.${job.extension}`);
    const res = await ff(['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], dir);
    expect(res.stderr).toBe('');
    const centre = await luma(out, 1, 'crop=20:20,');
    const corner = await luma(out, 1, 'crop=20:20:0:0,');
    const want = (g: ColorGrade) => gradePixel(g, undefined, 0x60 / 255, 0x60 / 255, 0x60 / 255)[1] * 255;
    expect(Math.abs(corner - want({ ...grade, nodes: [] }))).toBeLessThan(8);
    expect(Math.abs(centre - want(grade))).toBeLessThan(8);
    expect(centre).toBeGreaterThan(corner + 30);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg several power windows', () => {
  // Ellipse at the window's own position (x, y offsets), like the app's painter.
  const painter: MaskPainter = (m, w, h) => {
    const rx = (m.w * w) / 2, ry = (m.h * h) / 2, cx = w / 2 + m.x * w, cy = h / 2 + m.y * h;
    const inside = `lte(pow((X-${cx})/${rx},2)+pow((Y-${cy})/${ry},2),1)`;
    return execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:d=0.04,format=gray,geq=lum='255*${inside}'`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']).toString('base64');
  };
  it('two windows grade two places; a tracked window moves', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-win2-'));
    const file = join(dir, 'g.mp4');
    await ffOut(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x606060:s=540x960:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    const media: MediaItem[] = [{ id: 'g', name: 'g', kind: 'video', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const win = { shape: 'circle' as const, x: -0.25, y: -0.25, w: 0.3, h: 0.3 * (9 / 16), rotation: 0, feather: 0, round: 0, invert: false };
    const grade: ColorGrade = {
      ...NEUTRAL,
      nodes: [
        { ...newNode('Up'), exposure: 1.2, window: win },
        // Follows a path that moves 0.5 of the width to the right over the clip.
        { ...newNode('Down'), exposure: -1.5, window: { ...win, y: 0.25, follow: true } },
      ],
    };
    const tracking = { box: { x: 0.2, y: 0.7, w: 0.1, h: 0.1 }, at: 0, path: [{ t: 0, x: 0.25, y: 0.75 }, { t: 2, x: 0.75, y: 0.75 }] };
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, color: grade, tracking })) };
    const job = buildExport(p, { ...settings, codec: 'ffv1' }, {}, painter);
    expect(job.lutFiles.length).toBe(2);
    expect(job.maskFiles.length).toBe(2);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.lutFiles.forEach((txt, i) => writeFileSync(join(dir, `l${i}.cube`), txt));
    job.maskFiles.forEach((b64, i) => writeFileSync(join(dir, `m${i}.png`), Buffer.from(b64, 'base64')));
    const out = join(dir, `out.${job.extension}`);
    const res = await ff(['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], dir);
    expect(res.stderr).toBe('');
    // Window 1 (top left) brighter, the rest unchanged.
    const at = (t: number, x: number, y: number) => luma(out, t, `crop=16:16:${Math.round(x * 540) - 8}:${Math.round(y * 960) - 8},`);
    const plain = await at(0.1, 0.5, 0.5);
    expect(await at(0.1, 0.25, 0.25)).toBeGreaterThan(plain + 30);
    // Window 2 starts bottom left and is at bottom right near the end.
    expect(await at(0.1, 0.25, 0.75)).toBeLessThan(plain - 30);
    expect(Math.abs((await at(0.1, 0.75, 0.75)) - plain)).toBeLessThan(6);
    expect(await at(1.9, 0.73, 0.75)).toBeLessThan(plain - 30);
    expect(Math.abs((await at(1.9, 0.25, 0.75)) - plain)).toBeLessThan(6);
  }, 90000);
});
