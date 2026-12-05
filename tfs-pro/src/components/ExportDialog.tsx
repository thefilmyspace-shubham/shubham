import { useEffect, useMemo, useRef, useState } from 'react';
import { setState, useStore } from '../store';
import { ASPECT_SIZE, Project } from '../model/types';
import { buildExport, Codec, ExportSettings, QUALITY_LEVELS } from '../model/export';
import { loadLuts } from '../lib/luts';
import { checkProject, ProjectIssue } from '../lib/spell';
import { currentClient } from '../home';
import { seek } from '../actions';
import { maskPng, canvasMeasure } from '../lib/maskImage';
import { exportDuration } from '../model/timeline';
import { chooseExportPath, ExportProgress, ffmpegInfo, FfmpegInfo, isDesktop, runExport, telegramSend, telegramToken, withVideoColors } from '../lib/platform';
import { fmtTime } from '../lib/time';

type Level = keyof typeof QUALITY_LEVELS;
const RES: [number, string][] = [[720, '720p'], [1080, '1080p'], [1440, '2K'], [2160, '4K'], [4320, '8K']];
const PLACEHOLDER = ['Apna text likho', 'Add text', 'Title', 'Subtitle', 'Caption box', 'Highlight'];

interface Check { ok: boolean; text: string }

/** Pre-export check: warns only, never blocks the export. */
export function preExportChecks(p: Project, offlineIds: Set<string> = new Set()): Check[] {
  const out: Check[] = [];
  if (p.markers.length) out.push({ ok: false, text: `${p.markers.length} marker timeline pe baaki hain. Kaam pending to nahi?` });
  const placeholders = p.clips.filter((c) => c.text && PLACEHOLDER.includes(c.text.text.trim()));
  if (placeholders.length) out.push({ ok: false, text: `${placeholders.length} text clip mein abhi default text hai ("${placeholders[0].text!.text}").` });
  const offline = p.media.filter((m) => (!m.path || offlineIds.has(m.id)) && p.clips.some((c) => c.mediaId === m.id));
  if (offline.length) out.push({ ok: false, text: `${offline.length} media file ka path nahi mila: ${offline.map((m) => m.name).slice(0, 3).join(', ')}` });
  if (p.aspect === '9:16') {
    const outside = p.clips.filter((c) => c.text && (c.transform.y < -0.38 || c.transform.y > 0.28 || Math.abs(c.transform.x) > 0.42));
    if (outside.length) out.push({ ok: false, text: `${outside.length} text Reels safe zone ke bahar hai (UI ke neeche chhup sakta hai).` });
  }
  const empty = p.tracks.filter((t) => t.hidden && p.clips.some((c) => c.trackId === t.id));
  if (empty.length) out.push({ ok: false, text: `${empty.length} track hidden hai, wo export mein nahi aayega.` });
  if (!out.length) out.push({ ok: true, text: 'Sab theek: koi warning nahi.' });
  return out;
}

function sizeFor(p: Project, short: number) {
  const { w, h } = ASPECT_SIZE[p.aspect];
  const k = short / Math.min(w, h);
  const even = (n: number) => Math.round(n / 2) * 2;
  return { width: even(w * k), height: even(h * k) };
}

export function ExportDialog() {
  const project = useStore((s) => s.project);
  // The client's default export (Client Kit) is where the window starts.
  const kit = useMemo(() => currentClient()?.kit, []);
  const [level, setLevel] = useState<Level>(kit?.export?.level ?? 'simple');
  const [res, setRes] = useState(kit?.export?.res ?? 1080);
  const [spelling, setSpelling] = useState<ProjectIssue[] | null>(null);
  const [tg, setTg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    checkProject(project).then((x) => live && setSpelling(x), () => live && setSpelling([]));
    return () => {
      live = false;
    };
  }, [project]);
  const [fps, setFps] = useState(project.fps);
  const [quality, setQuality] = useState(18);
  const [gpu, setGpu] = useState(false);
  const [codec, setCodec] = useState<Codec>('h264');
  const [zeroCodec, setZeroCodec] = useState<Codec>('prores4444xq');
  const [audioKbps, setAudioKbps] = useState(320);
  const [loudness, setLoudness] = useState(true);
  const [info, setInfo] = useState<FfmpegInfo | null>(null);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const mediaCache = useStore((s) => s.mediaCache);
  const offlineIds = useMemo(() => new Set(Object.keys(mediaCache).filter((id) => mediaCache[id].offline)), [mediaCache]);
  const checks = useMemo(() => preExportChecks(project, offlineIds), [project, offlineIds]);
  const duration = exportDuration(project);

  useEffect(() => {
    ffmpegInfo().then((i) => {
      setInfo(i);
      if (i.encoders.includes('h264_nvenc')) setGpu(true);
    });
  }, []);

  const settings: ExportSettings = useMemo(() => {
    const size = sizeFor(project, res);
    const c: Codec =
      level === 'zero' ? zeroCodec : level === 'advanced' ? codec : gpu ? 'h264_nvenc' : 'h264';
    return { ...size, fps, codec: c, quality, audioKbps, loudness };
  }, [project, res, fps, quality, gpu, codec, zeroCodec, level, audioKbps, loudness]);

  // Rough size estimate so nobody is surprised by a 40 GB ProRes file.
  const mbps = settings.codec === 'prores4444xq' ? 1.7 * (settings.width * settings.height * settings.fps) / 1e6
    : settings.codec === 'ffv1' ? 2.6 * (settings.width * settings.height * settings.fps) / 1e6
    : (settings.width * settings.height * settings.fps * 0.15 * Math.pow(0.88, settings.quality - 18)) / 1e6;
  const sizeMb = (mbps * duration) / 8 + (audioKbps * duration) / 8000;

  const nvenc = info?.encoders.includes('h264_nvenc');
  const busy = progress !== null && !progress.done;
  const start = async () => {
    let job;
    try {
      job = buildExport(await withVideoColors(project), settings, await loadLuts(project), maskPng, canvasMeasure);
    } catch (e) {
      setProgress({ seconds: 0, done: true, error: String(e), output: '' });
      return;
    }
    const out = await chooseExportPath(project.name, job.extension);
    if (!out) return;
    setProgress({ seconds: 0, done: false, error: null, output: out });
    cancel.current = await runExport(job, out, setProgress);
  };

  const close = () => {
    if (busy) return;
    setState({ exportOpen: false });
  };

  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Export" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}>
        <div className="panel-head">
          <h2 style={{ fontSize: 18 }}>Export</h2>
          <button className="btn small" onClick={close} disabled={busy}>Close</button>
        </div>
        <div className="seg accent" role="group" aria-label="Export level">
          {(Object.keys(QUALITY_LEVELS) as Level[]).map((l) => (
            <button key={l} aria-pressed={level === l} onClick={() => setLevel(l)} style={{ flex: 1, padding: 8 }}>{QUALITY_LEVELS[l].label}</button>
          ))}
        </div>
        <p className="hint">{QUALITY_LEVELS[level].note}</p>

        <div className="grid2">
          <label className="field">
            <span>Resolution</span>
            <select value={res} onChange={(e) => setRes(Number(e.target.value))}>
              {RES.filter(([r]) => level !== 'simple' || r <= 2160).map(([r, l]) => (
                <option key={r} value={r}>{l} ({sizeFor(project, r).width}×{sizeFor(project, r).height})</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Frame rate</span>
            <select value={fps} onChange={(e) => setFps(Number(e.target.value))}>
              {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}
            </select>
          </label>
          {level === 'simple' && (
            <>
              <label className="field">
                <span>Quality</span>
                <select value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
                  <option value={23}>Good (chhoti file)</option>
                  <option value={18}>High (recommended)</option>
                  <option value={14}>Max</option>
                </select>
              </label>
              <label className="check" style={{ alignItems: 'center' }}>
                <input type="checkbox" checked={gpu} disabled={!nvenc} onChange={(e) => setGpu(e.target.checked)} />
                <span>GPU se fast export (NVIDIA){!nvenc && info?.found ? ' · is PC pe nahi mila' : ''}</span>
              </label>
            </>
          )}
          {level === 'advanced' && (
            <>
              <label className="field">
                <span>Codec</span>
                <select value={codec} onChange={(e) => setCodec(e.target.value as Codec)}>
                  <option value="h264">H.264 · CPU (x264)</option>
                  <option value="hevc">H.265 / HEVC · CPU (x265)</option>
                  <option value="h264_nvenc" disabled={!nvenc}>H.264 · NVIDIA GPU</option>
                  <option value="hevc_nvenc" disabled={!info?.encoders.includes('hevc_nvenc')}>H.265 · NVIDIA GPU</option>
                </select>
              </label>
              <label className="field">
                <span>Quality (CRF / CQ: kam = behtar, 0–51)</span>
                <input type="number" min={0} max={51} value={quality} onChange={(e) => setQuality(Math.max(0, Math.min(51, Number(e.target.value))))} />
              </label>
              <label className="field">
                <span>Audio</span>
                <select value={audioKbps} onChange={(e) => setAudioKbps(Number(e.target.value))}>
                  {[192, 256, 320].map((k) => <option key={k} value={k}>AAC {k} kbps</option>)}
                </select>
              </label>
            </>
          )}
          {level === 'zero' && (
            <label className="field">
              <span>Format</span>
              <select value={zeroCodec} onChange={(e) => setZeroCodec(e.target.value as Codec)}>
                <option value="prores4444xq">ProRes 4444 XQ (.mov) · 10-bit, alpha</option>
                <option value="ffv1">FFV1 lossless (.mkv) · bit-exact</option>
              </select>
            </label>
          )}
          <label className="check" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={loudness} onChange={(e) => setLoudness(e.target.checked)} />
            <span>Auto loudness -14 LUFS</span>
          </label>
        </div>

        <div className="field-row">
          <span>Length {fmtTime(duration, fps)} · {settings.width}×{settings.height} · {settings.codec}</span>
          <span className="val">~{sizeMb >= 1024 ? `${(sizeMb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(sizeMb))} MB`}</span>
        </div>

        <div className="field">
          <strong>Pre-export check</strong>
          {checks.filter((c) => !(c.ok && spelling?.length && c.text.startsWith('Sab theek'))).map((c, i) => (
            <div key={i} className={`check ${c.ok ? 'ok' : 'warn'}`}>{c.text}</div>
          ))}
          {spelling === null ? (
            <div className="check ok">Spelling check ho raha hai…</div>
          ) : spelling.length ? (
            <div className="check warn">
              {spelling.length} spelling galti ho sakti hai:{' '}
              {spelling.slice(0, 8).map((i, k) => (
                <button key={k} className="link" title="Us text pe jao" onClick={() => {
                  const c = project.clips.find((x) => x.id === i.clipId);
                  if (c) seek(c.start + 0.01);
                  setState({ selection: [i.clipId], mediaSelection: [], exportOpen: false });
                }}>{i.word}{i.suggestions[0] ? ` → ${i.suggestions[0]}` : ''}</button>
              ))}
            </div>
          ) : (
            <div className="check ok">Spelling theek (English + Hinglish{kit?.dictionary?.length ? ` + client ke ${kit.dictionary.length} shabd` : ''}).</div>
          )}
          {checks.some((c) => !c.ok) && <p className="hint">Ye sirf warning hai. Aap phir bhi export kar sakte ho.</p>}
        </div>

        {progress && (
          <div className="field">
            <div className="bar"><div style={{ width: `${Math.min(100, (progress.seconds / Math.max(0.01, duration)) * 100)}%` }} /></div>
            <div className="hint">
              {progress.error
                ? `Export fail: ${progress.error}`
                : progress.done
                  ? `Ho gaya: ${progress.output}${tg ? ` · ${tg}` : ''}`
                  : `Export ho raha hai… ${Math.round((progress.seconds / Math.max(0.01, duration)) * 100)}%`}
            </div>
          </div>
        )}

        {!isDesktop && <p className="hint">Browser preview mein export nahi chalta. Desktop app (Windows) mein FFmpeg se export hoga.</p>}
        {isDesktop && info && !info.found && (
          <p className="hint">FFmpeg nahi mila. ffmpeg.exe ko TFS Pro ke folder mein rakho ya PATH mein daalo.</p>
        )}
        <div className="inline" style={{ justifyContent: 'flex-end' }}>
          {busy && <button className="btn" onClick={() => cancel.current?.()}>Cancel</button>}
          {progress?.done && !progress.error && kit?.telegram && (
            <button className="btn" disabled={tg === 'Telegram pe bhej rahe hain…'} title={telegramToken() ? kit.telegram.chatId : 'Client Kit mein bot token daalo'} onClick={async () => {
              if (!telegramToken()) return setTg('Client Kit mein Telegram bot token daalo');
              setTg('Telegram pe bhej rahe hain…');
              try {
                await telegramSend(kit.telegram!.chatId, progress.output, project.name);
                setTg('Telegram pe chala gaya ✓');
              } catch (e) {
                setTg(`Telegram: ${e}`);
              }
            }}>Telegram pe bhejo</button>
          )}
          <button className="btn primary" disabled={!isDesktop || busy || !duration || (info !== null && !info.found)} onClick={() => void start()}>
            {checks.some((c) => !c.ok) ? 'Ignore & Export' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
