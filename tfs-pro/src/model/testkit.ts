// Shared helpers for the FFmpeg render tests (several files, so no test worker is blocked too long).
import { expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newProject } from './types';
import { buildExport, ExportSettings, FfmpegJob } from './export';
import { appFontFile } from './fonts';

export const S = { magnet: true, snapping: true, linkage: true };
export const settings: ExportSettings = { width: 540, height: 960, fps: 30, codec: 'h264', quality: 18, audioKbps: 320, loudness: true };

/** What the desktop app does in Rust: find each font file and copy it in as f<N>.font. */
export function placeFonts(job: FfmpegJob, dir: string) {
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


export const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('fc-match', ['sans']).status === 0;

/** Render a project with the FFmpeg on this machine; throws with FFmpeg's log when it fails. */
export function render(p: ReturnType<typeof newProject>, dir: string) {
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
export const luma = (file: string, at: number, crop = '') =>
  execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `${crop}scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])[0];

