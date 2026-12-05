import { useEffect, useMemo, useRef, useState } from 'react';
import { commit, setState, useStore } from '../store';
import { Check, estimateSeconds, fmtEta, learnRate, preExportChecks } from '../model/precheck';
import { bumpVersion, editorName, fillCaption, loadSend, saveSend } from '../lib/sendPrefs';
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
// Kept for older imports: the checks live in model/precheck.
export { preExportChecks } from '../model/precheck';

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
  const checks = useMemo(() => preExportChecks(project, offlineIds, spelling ?? []), [project, offlineIds, spelling]);
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const open = checks.filter((c) => !c.ok && !ignored.has(c.id));
  const fixable = open.filter((c) => c.fix && !c.manual);
  const fix = (list: Check[]) => commit((p) => list.reduce((q, c) => (c.fix ? c.fix(q) : q), p));
  const [send, setSend] = useState(loadSend);
  const changeSend = (patch: Partial<typeof send>) => {
    saveSend(patch);
    setSend((x) => ({ ...x, ...patch }));
  };
  const started = useRef(0);
  const sentFor = useRef('');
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

  const eta = estimateSeconds(project, settings.codec, settings.width, settings.height, settings.fps, duration);
  const caption = fillCaption(send.caption, { client: kit ? currentClient()?.name : undefined, project: project.name, version: 0, editor: editorName() });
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
    started.current = Date.now();
    cancel.current = await runExport(job, out, setProgress);
  };

  const toTelegram = async (output: string) => {
    if (!kit?.telegram) return;
    if (!telegramToken()) return setTg('Settings mein Telegram bot token daalo');
    setTg('Telegram pe bhej rahe hain…');
    try {
      await telegramSend(kit.telegram.chatId, output, sentCaption.current, send.document);
      setTg(`Telegram pe chala gaya${send.document ? ' (document)' : ''} ✓`);
    } catch (e) {
      setTg(`Telegram: ${e}`);
    }
  };
  const sentCaption = useRef('');
  // Finished: remember this PC's speed, number the version, send on if asked.
  useEffect(() => {
    if (!progress?.done || progress.error || sentFor.current === progress.output) return;
    sentFor.current = progress.output;
    learnRate(project, settings.codec, settings.width, settings.height, settings.fps, duration, (Date.now() - started.current) / 1000);
    const version = bumpVersion(project.id);
    sentCaption.current = fillCaption(send.caption, { client: currentClient()?.name, project: project.name, version, editor: editorName() });
    if (send.autoSend && kit?.telegram) void toTelegram(progress.output);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress]);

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
          <span className="val" title="Andaza: is computer pe pichhle exports se seekhta hai">~{sizeMb >= 1024 ? `${(sizeMb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(sizeMb))} MB`} · {fmtEta(eta)}</span>
        </div>
        {sizeMb > 1024 && level !== 'zero' && <p className="hint warn-text">File bahut badi banegi ({(sizeMb / 1024).toFixed(1)} GB) aur {fmtEta(eta)} lagenge. Upload ke liye Simple 1080p theek hai.</p>}

        <div className="field">
          <div className="field-row">
            <strong>Pre-export check</strong>
            {fixable.length > 1 && <button className="btn small" onClick={() => fix(fixable)}>Fix All ({fixable.length})</button>}
          </div>
          {spelling === null && <div className="check ok">Spelling check ho raha hai…</div>}
          {checks.map((c) => {
            const done = ignored.has(c.id);
            return (
              <div key={c.id} className={`check ${c.ok || done ? 'ok' : 'warn'} pre-row`}>
                <span>{c.text}{done ? ' · ignore kiya' : ''}</span>
                {!c.ok && !done && (
                  <span className="inline">
                    {c.id === 'spelling' && spelling?.[0] && (
                      <button className="btn small" title="Us text pe jao" onClick={() => {
                        const clip = project.clips.find((x) => x.id === spelling[0].clipId);
                        if (clip) seek(clip.start + 0.01);
                        setState({ selection: [spelling[0].clipId], mediaSelection: [], exportOpen: false });
                      }}>Dekho</button>
                    )}
                    {c.fix && <button className="btn small" title={c.fixLabel} onClick={() => fix([c])}>Fix</button>}
                    <button className="btn small" onClick={() => setIgnored((x) => new Set(x).add(c.id))}>Ignore</button>
                  </span>
                )}
              </div>
            );
          })}
          {open.length > 0 && <p className="hint">Ye sirf warning hai. Ignore karke bhi export ho jayega.</p>}
        </div>

        {kit?.telegram && (
          <div className="card-box">
            <div className="field-row"><b>Send to Telegram</b><span className="pill">{kit.telegram.chatId}</span></div>
            <label className="check"><input type="checkbox" checked={send.autoSend} onChange={(e) => changeSend({ autoSend: e.target.checked })} /> Export hote hi bhejo</label>
            <label className="check"><input type="checkbox" checked={send.document} onChange={(e) => changeSend({ document: e.target.checked })} /> Send as document (no compression)</label>
            <label className="field">
              <span>Caption · {'{client} {project} {version} {editor} {date}'}</span>
              <input value={send.caption} onChange={(e) => changeSend({ caption: e.target.value })} />
            </label>
            <small className="hint">Aisa jayega: {caption.replace('v0', `v${'{agla}'}`)}</small>
          </div>
        )}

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
            <button className="btn" disabled={tg === 'Telegram pe bhej rahe hain…'} title={telegramToken() ? kit.telegram.chatId : 'Settings mein bot token daalo'} onClick={() => void toTelegram(progress.output)}>Telegram pe bhejo</button>
          )}
          <button className="btn primary" disabled={!isDesktop || busy || !duration || (info !== null && !info.found)} onClick={() => void start()}>
            {open.length ? 'Ignore & Export' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
