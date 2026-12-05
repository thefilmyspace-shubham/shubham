import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ColorGrade, MediaItem, newProject, Project } from './types';
import { addMedia, addText, separateAudio, setSpeed, splitAt, trimClip, updateClip, clipEnd, freezeAt } from './timeline';
import { atempoChain, buildExport, ExportSettings, FfmpegJob, fontFamilies, MaskPainter, wrapText } from './export';
import { setValueAt, toggleKey } from './keyframes';
import { setAnim } from './animations';
import { appFontFile } from './fonts';
import { gradePixel, Lut, NEUTRAL, parseCube } from './color';
import { CURVE_PRESETS, srcAt } from './speedcurve';
import { Clip } from './types';

const S = { magnet: true, snapping: true, linkage: true };
const settings: ExportSettings = { width: 540, height: 960, fps: 30, codec: 'h264', quality: 18, audioKbps: 320, loudness: true };

describe('atempo', () => {
  it('chains for very slow speeds', () => {
    expect(atempoChain(0.25)).toEqual(['atempo=0.5', 'atempo=0.5']);
    expect(atempoChain(1)).toEqual([]);
    expect(atempoChain(2)).toEqual(['atempo=2']);
  });
});

describe('wrapText', () => {
  it('wraps long lines to fit the frame and keeps short ones', () => {
    expect(wrapText('Hello', 50, 1080)).toBe('Hello');
    const w = wrapText('Book now: 50% off on every order this Diwali', 96, 1080);
    expect(w.split('\n').length).toBeGreaterThan(1);
    for (const line of w.split('\n')) expect(line.length).toBeLessThanOrEqual(Math.floor((1080 * 0.9) / (96 * 0.56)));
  });
});

describe('fontFamilies', () => {
  it('picks a Devanagari font for Hindi text with the default font', () => {
    expect(fontFamilies('Is Diwali कुछ नया', 'Inter')[0]).toBe('Baloo 2');
    // A Latin-only font keeps Hindi fonts behind it.
    expect(fontFamilies('Sale अभी', 'Montserrat').slice(0, 2)).toEqual(['Montserrat', 'Baloo 2']);
    expect(fontFamilies('Hello', 'Anton')[0]).toBe('Anton');
    expect(fontFamilies('नमस्ते', 'Mukta')[0]).toBe('Mukta');
  });
});

/** What the desktop app does in Rust: find each font file and copy it in as f<N>.font. */
function placeFonts(job: FfmpegJob, dir: string) {
  job.fonts.forEach((req, i) => {
    for (const fam of req.families) {
      const own = appFontFile(fam, req.bold);
      if (own) return copyFileSync(join(__dirname, '../../public/fonts', own), join(dir, `f${i}.font`));
      const r = spawnSync('fc-match', ['-f', '%{file}|%{family}', `${fam}:${req.bold ? 'bold' : 'regular'}`], { encoding: 'utf8' });
      const [file, family] = r.stdout.split('|');
      if (file && family.toLowerCase().includes(fam.toLowerCase().split(' ')[0])) return copyFileSync(file, join(dir, `f${i}.font`));
    }
    const any = spawnSync('fc-match', ['-f', '%{file}', 'sans'], { encoding: 'utf8' }).stdout;
    copyFileSync(any, join(dir, `f${i}.font`));
  });
}

describe('buildExport', () => {
  it('rejects an empty timeline', () => {
    expect(() => buildExport(newProject(), settings)).toThrow();
  });

  it('layers clips, text and audio', () => {
    let p = newProject();
    const v: MediaItem = { id: 'v', name: 'v', kind: 'video', path: '/x/v.mp4', url: '', duration: 5, width: 1920, height: 1080, fps: 30, hasAudio: true };
    p = { ...p, media: [v] };
    p = addMedia(p, v, 0, S).project;
    p = addText(p, 1, 'Hello').project;
    const job = buildExport(p, settings);
    expect(job.textFiles).toEqual(['Hello']);
    expect(job.filter).toContain('overlay=');
    expect(job.filter).toContain('drawtext=textfile=t0.txt');
    expect(job.filter).toContain('fontfile=f0.font');
    expect(job.fonts).toHaveLength(1);
    expect(job.filter).toContain('amix=inputs=2');
    expect(job.inputs.filter((x) => x === '-i')).toHaveLength(3);
    expect(job.duration).toBe(5);
  });
});

// End-to-end: render a real file with the FFmpeg on this machine (skipped when it is missing).
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('fc-match', ['sans']).status === 0;
describe.skipIf(!hasFfmpeg)('ffmpeg render', () => {
  it('renders split, speed, trim, text, image and separated audio', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-'));
    const clipA = join(dir, 'a.mp4');
    const clipB = join(dir, 'b.mp4');
    const img = join(dir, 'logo.png');
    const song = join(dir, 'song.wav');
    const gen = (args: string[]) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
    gen(['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', clipA]);
    gen(['-f', 'lavfi', '-i', 'testsrc=s=1080x1920:r=30:d=3', '-c:v', 'libx264', clipB]);
    gen(['-f', 'lavfi', '-i', 'color=c=red:s=400x400', '-frames:v', '1', img]);
    gen(['-f', 'lavfi', '-i', 'sine=f=220:d=10', song]);

    const media: MediaItem[] = [
      { id: 'a', name: 'a', kind: 'video', path: clipA, url: '', duration: 4, width: 1920, height: 1080, fps: 30, hasAudio: true },
      { id: 'b', name: 'b', kind: 'video', path: clipB, url: '', duration: 3, width: 1080, height: 1920, fps: 30, hasAudio: false },
      { id: 'i', name: 'i', kind: 'image', path: img, url: '', duration: 0, width: 400, height: 400, fps: 30, hasAudio: false },
      { id: 's', name: 's', kind: 'audio', path: song, url: '', duration: 10, width: 0, height: 0, fps: 0, hasAudio: true },
    ];
    let p = { ...newProject(), media };
    const ra = addMedia(p, media[0], 0, S);
    p = addMedia(ra.project, media[1], 0, S).project;
    p = splitAt(p, 2, [], S).project;
    p = setSpeed(p, ra.clipId, 2, S);
    p = trimClip(p, ra.clipId, 'start', 0.2, S);
    p = separateAudio(p, ra.clipId);
    const ri = addMedia(p, media[2], 1, S, 'tr_overlay');
    p = updateClip(ri.project, ri.clipId, { transform: { scale: 0.3, x: 0.2, y: -0.2, rotation: 15, opacity: 0.8 } }, S);
    p = addMedia(p, media[3], 0, S).project;
    const t = addText(p, 0.5, "Diwali offer: 50% off! It's live");
    p = updateClip(t.project, t.clipId, { text: { text: "Diwali offer: 50% off! It's live", font: 'Sans', size: 0.05, color: '#FFD25E', bold: true, background: '#000000@0.5' } }, S);

    const job = buildExport(p, settings);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.textFiles.forEach((txt, i) => writeFileSync(join(dir, `t${i}.txt`), txt));
  job.lutFiles.forEach((txt, i) => writeFileSync(join(dir, `l${i}.cube`), txt));
    placeFonts(job, dir);
    const out = join(dir, `out.${job.extension}`);
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], { cwd: dir, encoding: 'utf8' });
    expect(r.stderr.split('\n').filter((l) => l && !/deprecated/i.test(l)).join('\n')).toBe('');
    expect(existsSync(out)).toBe(true);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', out], { encoding: 'utf8' }));
    expect(Math.abs(Number(probe.format.duration) - job.duration)).toBeLessThan(0.1);
    expect(probe.streams.find((x: { codec_type: string }) => x.codec_type === 'video').height).toBe(960);
  }, 60000);
});

/** Render a project with the FFmpeg on this machine; throws with FFmpeg's log when it fails. */
function render(p: ReturnType<typeof newProject>, dir: string) {
  const job = buildExport(p, settings);
  writeFileSync(join(dir, 'graph.txt'), job.filter);
  job.textFiles.forEach((txt, i) => writeFileSync(join(dir, `t${i}.txt`), txt));
  job.lutFiles.forEach((txt, i) => writeFileSync(join(dir, `l${i}.cube`), txt));
  placeFonts(job, dir);
  const out = join(dir, `out.${job.extension}`);
  const args = ['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out];
  writeFileSync(join(dir, 'args.json'), JSON.stringify(args));
  const run = spawnSync('ffmpeg', args, { cwd: dir, encoding: 'utf8' });
  if (run.status !== 0) {
    const again = spawnSync('ffmpeg', args.map((x) => (x === 'error' ? 'verbose' : x)), { cwd: dir, encoding: 'utf8' });
    throw new Error(`ffmpeg failed (status ${run.status}, signal ${run.signal}):\n${again.stderr.split('\n').filter((l) => !/Parsed_volume/.test(l)).slice(-25).join('\n')}`);
  }
  expect(run.stderr.split('\n').filter((l) => l && !/deprecated/i.test(l)).join('\n')).toBe('');
  return { job, out };
}

/** Average brightness (0-255) of the frame at a time. */
const luma = (file: string, at: number, crop = '') =>
  execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `${crop}scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])[0];

describe.skipIf(!hasFfmpeg)('ffmpeg keyframes', () => {
  const setup = () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-kf-'));
    const clipA = join(dir, 'a.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=1080x1920:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', clipA]);
    const media: MediaItem[] = [{ id: 'a', name: 'a', kind: 'video', path: clipA, url: '', duration: 3, width: 1080, height: 1920, fps: 30, hasAudio: true }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    return { dir, p: r.project, id: r.clipId };
  };
  const ramp = (c: Clip, prop: Parameters<typeof toggleKey>[1], a: number, b: number) =>
    setValueAt(setValueAt(toggleKey(toggleKey(c, prop, 0), prop, 2), prop, 0, a), prop, 2, b);
  type Anim = (c: Clip) => Clip;
  const cases: [string, Anim, boolean][] = [
    ['opacity', (c) => ramp(c, 'opacity', 0, 1), false],
    ['scale', (c) => ramp(c, 'scale', 0.5, 1), false],
    ['rotation', (c) => ramp(c, 'rotation', 0, 20), false],
    ['position', (c) => ramp(c, 'x', 0, 0.1), false],
    ['volume', (c) => ramp(c, 'volume', 0.2, 1), false],
    ['text scale', (c) => ramp(c, 'scale', 0.5, 1), true],
    ['text opacity', (c) => ramp(c, 'opacity', 0, 1), true],
    ['text position', (c) => ramp(c, 'y', 0, 0.1), true],
    ['text rotation', (c) => ramp(c, 'rotation', 0, 30), true],
  ];
  for (const [name, anim, onText] of cases) {
    it(`renders animated ${name}`, () => {
      const st = setup();
      const { dir, id } = st;
      let p = st.p;
      let target = id;
      if (onText) {
        const t = addText(p, 0, 'Zoom');
        p = t.project;
        target = t.clipId;
      }
      p = { ...p, clips: p.clips.map((c) => (c.id === target ? anim(c) : c)) };
      render(p, dir);
    }, 60000);
  }

  it('draws text with a box the same way whether it zooms or not', () => {
    // Big text with a half-transparent box over the white clip; once still, once "animated" from 1 to 1.
    const frame = (anim: boolean) => {
      const { dir, p: p0 } = setup();
      const t = addText(p0, 0, 'Diwali Sale');
      const style = { text: 'Diwali Sale', font: 'Sans', size: 0.08, color: '#FFD25E', bold: true, background: '#000000@0.6' };
      const p = { ...t.project, clips: t.project.clips.map((c) => (c.id === t.clipId ? (anim ? ramp({ ...c, text: style }, 'scale', 1, 1) : { ...c, text: style }) : c)) };
      const { job, out } = render(p, dir);
      expect(job.filter.includes('perspective=')).toBe(anim);
      // Middle of the frame: mostly box and letters.
      return luma(out, 1, 'crop=iw*0.5:ih*0.03,');
    };
    const still = frame(false);
    expect(still).toBeLessThan(200); // the box really darkens the white clip
    const zoomed = frame(true);
    expect(Math.abs(zoomed - still)).toBeLessThanOrEqual(3);
  }, 60000);

  it('renders all of them together and the picture really changes', () => {
    const { dir, p: p0, id } = setup();
    const all: Anim = (c) => ramp(ramp(ramp(ramp(ramp(c, 'opacity', 0, 1), 'scale', 0.5, 1), 'rotation', 0, 20), 'x', 0, 0.1), 'volume', 0.2, 1);
    let p = { ...p0, clips: p0.clips.map((c) => (c.id === id ? all(c) : c)) };
    const t = addText(p, 0, 'Zoom');
    p = { ...t.project, clips: t.project.clips.map((c) => (c.id === t.clipId ? all(c) : c)) };
    const { job, out } = render(p, dir);
    expect(job.filter).toContain('perspective=');
    // The white clip fades in and grows, so the frame gets brighter.
    const [a, b, c] = [luma(out, 0.1), luma(out, 1), luma(out, 2.5)];
    expect(a).toBeLessThan(20);
    expect(b).toBeGreaterThan(a + 20);
    expect(c).toBeGreaterThan(b + 20);
  }, 60000);
  it('renders animation presets with easing (pop in, slide out, pulse)', () => {
    const { dir, p: p0, id } = setup();
    // The white clip pops in (back ease overshoots) and fades out at the end.
    let p = { ...p0, clips: p0.clips.map((c) => (c.id === id ? setAnim(setAnim(c, 'in', 'pop', 0.6), 'out', 'fade', 0.5) : c)) };
    const t = addText(p, 0, 'Wah');
    p = { ...t.project, clips: t.project.clips.map((c) => (c.id === t.clipId ? setAnim(setAnim(c, 'in', 'slide-up', 0.4), 'loop', 'pulse', 0.6) : c)) };
    const { job, out } = render(p, dir);
    expect(job.filter).toContain('perspective=');
    const [a, mid, half, end] = [luma(out, 0.03), luma(out, 1.5), luma(out, 2.75), luma(out, 2.95)];
    expect(a).toBeLessThan(30);
    expect(mid).toBeGreaterThan(200);
    // Ease in: halfway through the fade it is still mostly there (linear would be half grey).
    expect(half).toBeGreaterThan(180);
    expect(end).toBeLessThan(110);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg colour grade', () => {
  /** A flat-colour clip, graded, and the RGB the export gives back. */
  const graded = (rgb: [number, number, number], grade: ColorGrade, luts: Record<string, Lut> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-col-'));
    const file = join(dir, 'c.png');
    const hex = rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x${hex}:s=540x960`, '-frames:v', '1', file]);
    const media: MediaItem[] = [{ id: 'c', name: 'c', kind: 'image', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, color: grade })) };
    const job = buildExport(p, { ...settings, codec: 'ffv1' }, luts);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.lutFiles.forEach((txt, i) => writeFileSync(join(dir, `l${i}.cube`), txt));
    const out = join(dir, `out.${job.extension}`);
    const run = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], { cwd: dir, encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(job.lutFiles.length).toBe(1);
    return [...execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', '0.5', '-i', out, '-frames:v', '1', '-vf', 'crop=64:64,scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])].map((v) => v / 255);
  };
  it('export colours match the preview maths (exposure, warmth, saturation)', () => {
    const grade: ColorGrade = { ...NEUTRAL, exposure: 0.6, temperature: 0.4, saturation: 0.3, contrast: 0.1 };
    const src: [number, number, number] = [0.45, 0.4, 0.35];
    const want = gradePixel(grade, undefined, ...src);
    const got = graded(src, grade);
    for (let i = 0; i < 3; i++) expect(Math.abs(got[i] - want[i])).toBeLessThan(0.035);
    expect(got[0]).toBeGreaterThan(src[0] + 0.1);
  }, 60000);
  it('applies the user LUT', () => {
    const inv = parseCube('LUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0\n');
    const got = graded([0.8, 0.2, 0.2], { ...NEUTRAL, lut: { path: 'inv.cube', name: 'inv', amount: 1 } }, { 'inv.cube': inv });
    expect(got[0]).toBeLessThan(0.3);
    expect(got[1]).toBeGreaterThan(0.7);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg speed curve', () => {
  /** A clip whose brightness tells its own time (60 per second) and a tone, with a speed curve. */
  const build = (smooth?: Clip['smooth'], d = 4, size = '320x568') => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-cv-'));
    const file = join(dir, 'ramp.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${size}:r=30:d=${d},format=gray,geq=lum='T*60'`, '-f', 'lavfi', '-i', `sine=f=440:d=${d}`, '-shortest', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
    const media: MediaItem[] = [{ id: 'r', name: 'r', kind: 'video', path: file, url: '', duration: d, width: Number(size.split('x')[0]), height: Number(size.split('x')[1]), fps: 30, hasAudio: true }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const hero = CURVE_PRESETS.find((c) => c.name === 'Hero')!;
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, curve: hero, smooth })) };
    return { dir, p, clip: p.clips.find((c) => c.mediaId === 'r')! };
  };
  it('picture follows the curve and the sound keeps the length', () => {
    const { dir, p, clip } = build();
    const { out } = render(p, dir);
    for (const T of [0.3, 1.2, 2.0, 2.6, 3.6]) {
      const want = srcAt(clip, T) * 60;
      expect(Math.abs(luma(out, T, 'crop=32:32,') - want)).toBeLessThan(12);
    }
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', out], { encoding: 'utf8' }));
    const audio = probe.streams.find((x: { codec_type: string }) => x.codec_type === 'audio');
    expect(Math.abs(Number(audio.duration) - 4)).toBeLessThan(0.1);
  }, 60000);
  it('smooth slow-mo (blend and optical flow) export without errors', () => {
    for (const smooth of ['blend', 'flow'] as const) {
      // Small and short: optical flow is slow and blocks the test worker.
      const { dir, p } = build(smooth, 1.5, '96x170');
      const { job } = render(p, dir);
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
  const run = (invert: boolean) => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-mask-'));
    const file = join(dir, 'w.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=540x960:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    const media: MediaItem[] = [{ id: 'w', name: 'w', kind: 'video', path: file, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false }];
    const r = addMedia({ ...newProject(), media }, media[0], 0, S);
    const mask = { shape: 'circle' as const, x: 0, y: 0, w: 0.5, h: 0.5 * (9 / 16), rotation: 0, feather: 0, round: 0, invert };
    const p = { ...r.project, clips: r.project.clips.map((c) => ({ ...c, mask, transform: { ...c.transform, flip: true } })) };
    const job = buildExport(p, settings, {}, painter);
    expect(job.maskFiles.length).toBe(1);
    writeFileSync(join(dir, 'graph.txt'), job.filter);
    job.maskFiles.forEach((b64, i) => writeFileSync(join(dir, `m${i}.png`), Buffer.from(b64, 'base64')));
    const out = join(dir, `out.${job.extension}`);
    const res = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...job.inputs, '-filter_complex_script', 'graph.txt', ...job.output, out], { cwd: dir, encoding: 'utf8' });
    expect(res.stderr).toBe('');
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', out], { encoding: 'utf8' }));
    expect(Math.abs(Number(probe.format.duration) - 2)).toBeLessThan(0.1);
    return { centre: luma(out, 1.5, 'crop=20:20,'), corner: luma(out, 1.5, 'crop=20:20:0:0,') };
  };
  it('shows the clip only inside the shape, to the end of the clip', () => {
    const { centre, corner } = run(false);
    expect(centre).toBeGreaterThan(230);
    expect(corner).toBeLessThan(20);
  }, 60000);
  it('invert hides the inside', () => {
    const { centre, corner } = run(true);
    expect(centre).toBeLessThan(20);
    expect(corner).toBeGreaterThan(230);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg transitions', () => {
  /** Red clip then blue clip, 2 s each, with a 1 s transition on the cut at 2 s. */
  const build = (type: 'dissolve' | 'black' | 'push-left') => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-tr-'));
    const red = join(dir, 'red.mp4');
    const blue = join(dir, 'blue.mp4');
    for (const [file, color] of [[red, 'red'], [blue, 'blue']]) {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=540x960:r=30:d=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    }
    const media: MediaItem[] = [
      { id: 'r', name: 'r', kind: 'video', path: red, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false },
      { id: 'b', name: 'b', kind: 'video', path: blue, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false },
    ];
    let p = { ...newProject(), media };
    p = addMedia(p, media[0], 0, S).project;
    const rb = addMedia(p, media[1], 2, S);
    p = { ...rb.project, clips: rb.project.clips.map((c) => (c.id === rb.clipId ? { ...c, transition: { type, duration: 1 } } : c)) };
    return render(p, dir).out;
  };
  /** Average R, G, B of a frame. */
  const rgb = (file: string, at: number, crop = '') =>
    [...execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `${crop}scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];

  it('dissolves red into blue (both files end exactly at the cut: frozen frames)', () => {
    const out = build('dissolve');
    const [r0, , b0] = rgb(out, 1.2);
    const [r1, , b1] = rgb(out, 2);
    const [r2, , b2] = rgb(out, 2.8);
    expect(r0).toBeGreaterThan(200);
    expect(b0).toBeLessThan(40);
    expect(r1).toBeGreaterThan(80); // half and half
    expect(b1).toBeGreaterThan(80);
    expect(r2).toBeLessThan(40);
    expect(b2).toBeGreaterThan(200);
  }, 60000);

  it('dips to black between the clips', () => {
    const out = build('black');
    const mid = rgb(out, 2);
    expect(Math.max(...mid)).toBeLessThan(40);
    expect(rgb(out, 1)[0]).toBeGreaterThan(200);
    expect(rgb(out, 3)[2]).toBeGreaterThan(200);
  }, 60000);

  it('pushes red out to the left while blue comes in', () => {
    const out = build('push-left');
    // At the cut both are half way: left half red, right half blue.
    expect(rgb(out, 2, 'crop=iw*0.3:ih:0:0,')[0]).toBeGreaterThan(200);
    expect(rgb(out, 2, 'crop=iw*0.3:ih:iw*0.7:0,')[2]).toBeGreaterThan(200);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg freeze, mirror, switched-off clips', () => {
  const rgb = (file: string, at: number, crop = '') =>
    [...execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `${crop}scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];

  it('holds the frozen frame, mirrors, and leaves out a switched-off clip', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-fz-'));
    // 2 s clip: red for the first second, blue after; left half green / right half red throughout is not needed.
    const src = join(dir, 'rb.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=540x960:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=blue:s=540x960:r=30:d=1',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);
    const half = join(dir, 'half.png');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=270x960,pad=540:960:0:0:color=blue', '-frames:v', '1', half]);
    const media: MediaItem[] = [
      { id: 'v', name: 'v', kind: 'video', path: src, url: '', duration: 2, width: 540, height: 960, fps: 30, hasAudio: false },
      { id: 'i', name: 'i', kind: 'image', path: half, url: '', duration: 0, width: 540, height: 960, fps: 30, hasAudio: false },
    ];
    let p = { ...newProject(), media };
    p = addMedia(p, media[0], 0, S).project;
    // Freeze the red frame at 0.5 s for 3 s: red 0-3.5 (still from 0.5 on), red 3.5-4, blue 4-5.
    p = freezeAt(p, p.clips[0].id, 0.5, S, 3).project;
    // Mirrored half-red/half-blue image after it on the main track (5-8 s): left side shows blue.
    const img = addMedia(p, media[1], 0, S);
    p = { ...img.project, clips: img.project.clips.map((c) => (c.id === img.clipId ? { ...c, transform: { ...c.transform, flip: true } } : c)) };
    expect(clipEnd(p.clips.find((c) => c.id === img.clipId)!)).toBeCloseTo(8);
    // A switched-off copy on the overlay track would cover 0-8 s if it were drawn.
    const over = addMedia(p, media[1], 0, S, 'tr_overlay');
    p = { ...over.project, clips: over.project.clips.map((c) => (c.id === over.clipId ? { ...c, out: 8, disabled: true } : c)) };
    const out = render(p, dir).out;
    const at = (t: number, crop = '') => rgb(out, t, crop);
    expect(at(0.2)[0]).toBeGreaterThan(200);
    expect(at(2)[0]).toBeGreaterThan(200); // frozen red, and the overlay is not drawn
    expect(at(2)[2]).toBeLessThan(40);
    expect(at(3.7)[0]).toBeGreaterThan(200); // the clip goes on after the still
    expect(at(4.5)[2]).toBeGreaterThan(200);
    expect(at(6.5, 'crop=iw*0.3:ih:0:0,')[2]).toBeGreaterThan(200); // mirrored
    expect(at(6.5, 'crop=iw*0.3:ih:iw*0.7:0,')[0]).toBeGreaterThan(200);
  }, 60000);
});

describe.skipIf(!hasFfmpeg)('ffmpeg HDR', () => {
  it('turns HLG footage into normal colour (not grey and dull)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tfs-hlg-'));
    const src = join(dir, 'hlg.mp4');
    // Pure red recorded as HLG (BT.2020, 10-bit), like DJI / iPhone HDR.
    const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0xC02020:s=540x960:r=30:d=1',
      '-vf', 'zscale=tin=bt709:min=bt709:pin=bt709:rin=tv:t=arib-std-b67:m=bt2020nc:p=bt2020:r=tv:npl=1000,format=yuv420p10le',
      '-c:v', 'libx265', '-x265-params', 'log-level=error', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', src]);
    if (made.status !== 0) return; // no zscale / x265 here
    const m: MediaItem = { id: 'v', name: 'v', kind: 'video', path: src, url: '', duration: 1, width: 540, height: 960, fps: 30, hasAudio: false };
    const px = (color?: MediaItem['color']) => {
      let p: Project = { ...newProject(), media: [{ ...m, color }] };
      p = addMedia(p, p.media[0], 0, S).project;
      const sub = mkdtempSync(join(dir, 'r'));
      const out = render(p, sub).out;
      return [...execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', '0.5', '-i', out, '-frames:v', '1', '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
    };
    const [r0, g0] = px(undefined);
    const [r1, g1, b1] = px('hlg');
    // Without tone mapping the red comes out washed out; with it, close to the real 0xC02020.
    expect(r1 - g1).toBeGreaterThan((r0 - g0) * 1.3);
    expect(Math.abs(r1 - 0xc0)).toBeLessThan(40);
    expect(g1).toBeLessThan(70);
    expect(b1).toBeLessThan(70);
  }, 60000);
});
