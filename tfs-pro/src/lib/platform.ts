// Everything that differs between the desktop app (Tauri) and the browser preview lives here.
import { MediaItem, MediaKind, Project, uid } from '../model/types';
import { Library, parseLibrary } from '../model/library';
import { binForPath, binForRelative } from '../model/bins';
import type { FfmpegJob } from '../model/export';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const VIDEO = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mxf', 'mts', 'm2ts', '3gp'];
const AUDIO = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus'];
const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

export function kindOf(name: string): MediaKind | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (VIDEO.includes(ext)) return 'video';
  if (AUDIO.includes(ext)) return 'audio';
  if (IMAGE.includes(ext)) return 'image';
  return null;
}

const core = () => import('@tauri-apps/api/core');

interface Probe {
  duration: number;
  width: number;
  height: number;
  fps: number;
  has_audio: boolean;
  has_video: boolean;
  codec: string;
  pix_fmt: string;
  /** "hlg", "pq" or "" (normal). */
  hdr?: string;
}

/**
 * Videos the webview may not play smoothly (or at all) get a 720p H.264 proxy for preview:
 * anything that is not 8-bit H.264 (HEVC, 10-bit D-Log, ProRes…) or is above 1080p.
 */
export function needsProxy(p: Partial<Probe>): boolean {
  if (!p.has_video) return false;
  const h264 = p.codec === 'h264' && /^yuvj?420p$/.test(p.pix_fmt ?? '');
  return !h264 || !!p.hdr || Math.max(p.width ?? 0, p.height ?? 0) > 1920;
}

/** Read duration and size from the file using a hidden media element. */
function probeElement(url: string, kind: MediaKind): Promise<Partial<Probe>> {
  return new Promise((resolve) => {
    const done = (v: Partial<Probe>) => {
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => resolve({}), 5000);
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => done({ width: img.naturalWidth, height: img.naturalHeight, duration: 0 });
      img.onerror = () => done({});
      img.src = url;
      return;
    }
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    el.muted = true;
    el.onloadedmetadata = () => {
      const v = el as HTMLVideoElement;
      done({ duration: el.duration, width: v.videoWidth || 0, height: v.videoHeight || 0 });
    };
    el.onerror = () => done({});
    el.src = url;
  });
}

/** A small JPEG of the frame at about one third of the clip. */
export function makeThumb(url: string, kind: MediaKind, duration: number): Promise<string | undefined> {
  if (kind === 'audio') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(undefined), 6000);
    const draw = (src: CanvasImageSource, w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = Math.max(1, Math.round((160 * h) / Math.max(1, w)));
      const ctx = c.getContext('2d');
      if (!ctx || !w) return finish(undefined);
      ctx.drawImage(src, 0, 0, c.width, c.height);
      try {
        finish(c.toDataURL('image/jpeg', 0.7));
      } catch {
        finish(undefined);
      }
    };
    if (kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => draw(img, img.naturalWidth, img.naturalHeight);
      img.onerror = () => finish(undefined);
      img.src = url;
      return;
    }
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => {
      v.currentTime = Math.min(duration / 3, 1.5);
    };
    v.onseeked = () => draw(v, v.videoWidth, v.videoHeight);
    v.onerror = () => finish(undefined);
    v.src = url;
  });
}

function makeItem(name: string, path: string, url: string, kind: MediaKind, probe: Partial<Probe>): MediaItem {
  const duration = probe.duration ?? 0;
  return {
    id: uid('med'),
    name,
    kind,
    path,
    url,
    duration: Number.isFinite(duration) ? duration : 0,
    width: probe.width || 0,
    height: probe.height || 0,
    fps: probe.fps || 30,
    hasAudio: probe.has_audio ?? kind !== 'image',
    needsProxy: kind === 'video' && needsProxy(probe),
    playable: kind === 'video' && probe.codec === 'h264' && /^yuvj?420p$/.test(probe.pix_fmt ?? '') && !probe.hdr,
    ...(kind === 'video' && probe.hdr !== undefined ? { color: probe.hdr === 'hlg' || probe.hdr === 'pq' ? probe.hdr : 'sdr' } : {}),
  };
}

/** Run `fn` over items with at most `limit` running at once, keeping order. */
async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Import progress: how many files are ready out of how many. */
export type ImportProgress = (done: number, total: number) => void;

const MEDIA_FILTER = [{ name: 'Media', extensions: [...VIDEO, ...AUDIO, ...IMAGE, ...VIDEO.map((x) => x.toUpperCase())] }];

/** Ask for files and return them as media items. */
export async function pickMedia(progress?: ImportProgress, defaultPath?: string): Promise<MediaItem[]> {
  if (isDesktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple: true, filters: MEDIA_FILTER, title: 'Files chuno (Ctrl+A = sab, Ctrl/Shift = kai)', defaultPath });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    return importPaths(paths, progress);
  }
  return pickBrowser(false, progress);
}

/** Ask for one or more folders and import every media file inside (sub-folders too). */
export async function pickFolder(progress?: ImportProgress, defaultPath?: string): Promise<MediaItem[]> {
  if (isDesktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    // Windows shows only sub-folders here, never files: that is normal.
    const picked = await open({ directory: true, multiple: true, defaultPath, title: 'Folder chuno — files yahan nahi dikhti, bas folder pe click karke "Select Folder" dabao' });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    return importPaths(paths, progress);
  }
  return pickBrowser(true, progress);
}

function pickBrowser(folder: boolean, progress?: ImportProgress): Promise<MediaItem[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) input.setAttribute('webkitdirectory', '');
    else input.accept = 'video/*,audio/*,image/*';
    input.onchange = async () => resolve(await importFiles(Array.from(input.files ?? []), progress));
    input.click();
  });
}

/** Desktop: files and folders (expanded) are probed in parallel with ffprobe. Thumbnails and proxies come later. */
/** Desktop: the media files inside these folders (sub-folders too). */
export async function listMedia(paths: string[]): Promise<string[]> {
  if (!isDesktop) return [];
  const { invoke } = await core();
  try {
    return await invoke<string[]>('list_media', { paths });
  } catch {
    return [];
  }
}

export async function importPaths(paths: string[], progress?: ImportProgress): Promise<MediaItem[]> {
  const { invoke, convertFileSrc } = await core();
  if (!paths.length) return [];
  progress?.(0, 0);
  let files = paths;
  try {
    files = await invoke<string[]>('list_media', { paths });
  } catch {
    // Older backend: use the paths as given.
  }
  let done = 0;
  progress?.(0, files.length);
  const items = await pool(files, 8, async (path) => {
    const item = await importPath(path);
    progress?.(++done, files.length);
    // A picked folder stays a folder in the Media panel.
    if (item) item.bin = binForPath(path, paths) || undefined;
    return item;
  });
  return items.filter((x): x is MediaItem => x !== null);

  async function importPath(path: string): Promise<MediaItem | null> {
    const name = path.split(/[\\/]/).pop() ?? path;
    const kind = kindOf(name);
    if (!kind) return null;
    const url = convertFileSrc(path);
    let probe: Partial<Probe> = {};
    try {
      probe = await invoke<Probe>('probe_media', { path });
    } catch {
      probe = await probeElement(url, kind); // FFmpeg missing: ask the webview.
    }
    return makeItem(name, path, url, kind, probe);
  }
}

/** Browser preview: files dropped or picked become blob: URLs. */
export async function importFiles(files: File[], progress?: ImportProgress): Promise<MediaItem[]> {
  const media = files.filter((f) => kindOf(f.name));
  let done = 0;
  progress?.(0, media.length);
  return pool(media, 6, async (file) => {
    const kind = kindOf(file.name)!;
    const url = URL.createObjectURL(file);
    const path = (file as File & { path?: string }).path ?? '';
    const item = makeItem(file.name, path, url, kind, await probeElement(url, kind));
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    if (rel) item.bin = binForRelative(rel) || undefined;
    progress?.(++done, media.length);
    return item;
  });
}

/** Desktop: thumbnail made by FFmpeg (works for HEVC / 10-bit too). */
export async function ffmpegThumb(m: MediaItem): Promise<string | undefined> {
  const { invoke } = await core();
  return invoke<string>('make_thumb', { path: m.path, duration: m.duration }).catch(() => undefined);
}

/** Desktop: filmstrip image for the timeline. */
export async function filmstrip(m: MediaItem): Promise<{ url: string; frames: number } | undefined> {
  const { invoke, convertFileSrc } = await core();
  const r = await invoke<{ path: string; frames: number }>('make_filmstrip', { path: m.path, duration: m.duration }).catch(() => undefined);
  return r && { url: convertFileSrc(r.path), frames: r.frames };
}

export const PEAKS_PER_SEC = 50;

/** Waveform peaks: FFmpeg in the desktop app, Web Audio in the browser preview. */
/** Auto Beats (desktop): tempo and beat times of a music file. */
export async function detectBeats(m: MediaItem): Promise<{ bpm: number; times: number[] }> {
  if (!isDesktop || !m.path) throw new Error('Auto Beats desktop app mein chalta hai');
  const { invoke } = await core();
  return invoke<{ bpm: number; times: number[] }>('detect_beats', { path: m.path });
}

/** Reference video (desktop): times where its shots change. */
export async function sceneCuts(path: string, threshold = 0.3): Promise<number[]> {
  if (!isDesktop) throw new Error('Reference ke cuts dhundhna desktop app mein chalta hai');
  const { invoke } = await core();
  return invoke<number[]>('scene_cuts', { path, threshold });
}

export async function waveform(m: MediaItem): Promise<Uint8Array | undefined> {
  if (isDesktop && m.path) {
    const { invoke } = await core();
    const v = await invoke<number[]>('make_waveform', { path: m.path }).catch(() => undefined);
    return v && Uint8Array.from(v);
  }
  try {
    const buf = await (await fetch(m.url)).arrayBuffer();
    const ctx = new OfflineAudioContext(1, 1, 8000);
    const audio = await ctx.decodeAudioData(buf);
    const data = audio.getChannelData(0);
    const block = Math.max(1, Math.round(audio.sampleRate / PEAKS_PER_SEC));
    const out = new Uint8Array(Math.ceil(data.length / block));
    for (let i = 0; i < out.length; i++) {
      let peak = 0;
      for (let j = i * block, e = Math.min(data.length, j + block); j < e; j++) peak = Math.max(peak, Math.abs(data[j]));
      out[i] = Math.min(255, Math.round(peak * 255));
    }
    return out;
  } catch {
    return undefined;
  }
}

/** Desktop: which of these files are gone. */
export async function missingFiles(paths: string[]): Promise<boolean[]> {
  if (!isDesktop || !paths.length) return paths.map(() => false);
  const { invoke } = await core();
  return invoke<boolean[]>('missing_files', { paths }).catch(() => paths.map(() => false));
}

/** Desktop: ask where a moved file is now. */
export async function pickReplacement(name: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const ext = name.split('.').pop() ?? '';
  const picked = await open({
    multiple: false,
    title: `"${name}" kahan hai? Nayi jagah se chuno`,
    filters: ext ? [{ name, extensions: [ext.toLowerCase(), ext.toUpperCase()] }, MEDIA_FILTER[0]] : MEDIA_FILTER,
  });
  return typeof picked === 'string' ? picked : null;
}

/** Desktop: asset URL for a path. */
export async function fileUrl(path: string): Promise<string> {
  const { convertFileSrc } = await core();
  return convertFileSrc(path);
}

/** Desktop: build (or reuse) a preview proxy. Resolves to a URL the webview can play. */
export async function buildProxy(m: MediaItem): Promise<string> {
  const { invoke, convertFileSrc } = await core();
  // Team folder: reuse a teammate's proxy of the same footage, and share the ones made here.
  const team = localStorage.getItem('tfs.team.dir') || null;
  const path = await invoke<string>('make_proxy', { path: m.path, duration: m.duration, team });
  return convertFileSrc(path);
}

/** Desktop: proxy progress events, by source path. */
export async function onProxyProgress(cb: (path: string, pct: number) => void): Promise<() => void> {
  if (!isDesktop) return () => undefined;
  const { listen } = await import('@tauri-apps/api/event');
  return listen<{ path: string; pct: number }>('proxy-progress', (e) => cb(e.payload.path, e.payload.pct));
}

// Auto Captions (desktop): Whisper on this computer.
export interface CaptionModel { id: string; label: string; size_mb: number; ready: boolean }
export interface Transcript { lang: string; words: { t0: number; t1: number; text: string }[] }

export async function captionModels(): Promise<CaptionModel[]> {
  if (!isDesktop) return [];
  const { invoke } = await core();
  return invoke<CaptionModel[]>('captions_models');
}
export async function downloadCaptionModel(model: string): Promise<void> {
  const { invoke } = await core();
  await invoke('captions_download', { model });
}
export async function transcribe(path: string, lang: string, model: string, from?: number, to?: number): Promise<Transcript> {
  const { invoke } = await core();
  return invoke<Transcript>('transcribe', { path, lang, model, from, to });
}
export async function cancelCaptions(): Promise<void> {
  if (!isDesktop) return;
  const { invoke } = await core();
  await invoke('captions_cancel');
}
export async function onCaptionsProgress(cb: (stage: 'download' | 'listen', pct: number) => void): Promise<() => void> {
  if (!isDesktop) return () => undefined;
  const { listen } = await import('@tauri-apps/api/event');
  return listen<{ stage: 'download' | 'listen'; pct: number }>('captions-progress', (e) => cb(e.payload.stage, e.payload.pct));
}

/** After loading a project, rebuild preview URLs from the saved paths. */
export async function relinkUrls(p: Project): Promise<Project> {
  if (!isDesktop) return { ...p, media: p.media.map((m) => ({ ...m, url: m.url.startsWith('blob:') ? '' : m.url })) };
  const { convertFileSrc } = await core();
  return { ...p, media: p.media.map((m) => ({ ...m, url: m.path ? convertFileSrc(m.path) : '' })) };
}

export const projectJson = (p: Project) => JSON.stringify({ ...p, media: p.media.map((m) => ({ ...m, url: '' })) });

export async function autosave(p: Project): Promise<void> {
  if (isDesktop) {
    const { invoke } = await core();
    await invoke('autosave', { id: p.id, json: projectJson(p) });
  } else {
    localStorage.setItem('tfs.autosave', projectJson(p));
  }
}

export async function loadLatestAutosave(): Promise<Project | null> {
  try {
    let raw: string | null;
    if (isDesktop) {
      const { invoke } = await core();
      raw = await invoke<string | null>('latest_autosave');
    } else {
      raw = localStorage.getItem('tfs.autosave');
    }
    if (!raw) return null;
    const p = JSON.parse(raw) as Project;
    return p.version === 1 ? relinkUrls(p) : null;
  } catch {
    return null;
  }
}

// Home screen library. Desktop: files in the app data folder. Browser preview: localStorage.

export async function readLibrary(): Promise<Library | null> {
  try {
    const raw = isDesktop ? await (await core()).invoke<string | null>('library_read') : localStorage.getItem('tfs.library');
    return raw ? parseLibrary(raw) : null;
  } catch {
    return null;
  }
}

export async function writeLibrary(lib: Library): Promise<void> {
  const json = JSON.stringify(lib);
  if (isDesktop) await (await core()).invoke('library_write', { json });
  else localStorage.setItem('tfs.library', json);
}

/** Save a project into the library (and keep a rolling backup copy on desktop). */
export async function writeProject(p: Project): Promise<void> {
  const json = projectJson(p);
  if (isDesktop) {
    const { invoke } = await core();
    await invoke('project_write', { id: p.id, json });
    await invoke('autosave', { id: p.id, json }).catch(() => undefined);
  } else {
    localStorage.setItem(`tfs.proj.${p.id}`, json);
  }
}

export async function readProject(id: string): Promise<Project> {
  const raw = isDesktop ? await (await core()).invoke<string>('project_read', { id }) : localStorage.getItem(`tfs.proj.${id}`);
  if (!raw) throw new Error('project file nahi mili');
  return relinkUrls(JSON.parse(raw));
}

export async function removeProject(id: string): Promise<void> {
  if (isDesktop) await (await core()).invoke('project_remove', { id });
  else localStorage.removeItem(`tfs.proj.${id}`);
}

export async function readEditLog(id: string): Promise<string | null> {
  try {
    return isDesktop ? await (await core()).invoke<string | null>('editlog_read', { id }) : localStorage.getItem(`tfs.log.${id}`);
  } catch {
    return null;
  }
}

export async function writeEditLog(id: string, json: string): Promise<void> {
  if (isDesktop) await (await core()).invoke('editlog_write', { id, json });
  else localStorage.setItem(`tfs.log.${id}`, json);
}

/** Projects auto-saved before the library existed, so the first Home screen isn't empty. */
export async function legacyProjects(): Promise<Project[]> {
  try {
    const raws = isDesktop ? await (await core()).invoke<string[]>('legacy_autosaves') : [localStorage.getItem('tfs.autosave')].filter((x): x is string => !!x);
    const out: Project[] = [];
    for (const raw of raws) {
      try {
        const p = JSON.parse(raw) as Project;
        if (p.version === 1 && p.id && !out.some((x) => x.id === p.id)) out.push(await relinkUrls(p));
      } catch {
        /* skip broken file */
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Pick one folder and return its path (Client Kit media location). */
export async function pickDirectory(title: string): Promise<string | null> {
  if (!isDesktop) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({ directory: true, multiple: false, title });
  return typeof picked === 'string' ? picked : null;
}

/** Pick an image and shrink it to a small square data URL (client logo). */
export function pickLogo(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const img = new Image();
      img.onload = () => {
        const size = 96;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d')!;
        const k = Math.max(size / img.width, size / img.height);
        ctx.drawImage(img, (size - img.width * k) / 2, (size - img.height * k) / 2, img.width * k, img.height * k);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(file);
    };
    input.click();
  });
}

/** Save As / Save to a .tfsproj file. Returns the path, or null when cancelled or in the browser. */
export async function saveProjectFile(p: Project, path: string | null): Promise<string | null> {
  const json = projectJson(p);
  if (!isDesktop) {
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${p.name}.tfsproj`;
    a.click();
    return null;
  }
  let target = path;
  if (!target) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    target = await save({ defaultPath: `${p.name}.tfsproj`, filters: [{ name: 'TFS Pro project', extensions: ['tfsproj'] }] });
    if (!target) return null;
  }
  const { invoke } = await core();
  await invoke('write_text', { path: target, contents: json });
  return target;
}

/** Save a text file the user picks the place for (SRT…). In the browser: a download. */
export async function saveTextFile(name: string, contents: string): Promise<boolean> {
  if (!isDesktop) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([contents], { type: 'text/plain' }));
    a.download = name;
    a.click();
    return true;
  }
  const ext = name.split('.').pop() ?? 'txt';
  const { save } = await import('@tauri-apps/plugin-dialog');
  const target = await save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!target) return false;
  const { invoke } = await core();
  await invoke('write_text', { path: target, contents });
  return true;
}

/** Open a text file of one kind (.tfspreset, .tfskeys …) and return its contents, or null. */
export async function openTextFile(ext: string, label: string): Promise<string | null> {
  if (isDesktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ filters: [{ name: label, extensions: [ext] }] });
    if (!path || Array.isArray(path)) return null;
    const { invoke } = await core();
    return invoke<string>('read_text', { path });
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `.${ext},application/json`;
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? await file.text() : null);
    };
    input.click();
  });
}

export async function openProjectFile(): Promise<{ project: Project; path: string | null } | null> {
  if (isDesktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ filters: [{ name: 'TFS Pro project', extensions: ['tfsproj'] }] });
    if (!path || Array.isArray(path)) return null;
    const { invoke } = await core();
    const raw = await invoke<string>('read_text', { path });
    return { project: await relinkUrls(JSON.parse(raw)), path };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.tfsproj,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve({ project: await relinkUrls(JSON.parse(await file.text())), path: null });
    };
    input.click();
  });
}

export interface FfmpegInfo {
  found: boolean;
  path: string;
  version: string;
  encoders: string[];
}

export async function ffmpegInfo(): Promise<FfmpegInfo> {
  if (!isDesktop) return { found: false, path: '', version: '', encoders: [] };
  const { invoke } = await core();
  return invoke<FfmpegInfo>('ffmpeg_info');
}

export interface ExportProgress {
  seconds: number;
  done: boolean;
  error: string | null;
  output: string;
}

export async function chooseExportPath(name: string, extension: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  return save({ defaultPath: `${name}.${extension}`, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
}

/** Run the export in the desktop app; progress arrives through onProgress. */
/** Projects made before HDR detection: look up the colour of their videos (HDR is tone mapped on export). */
export async function withVideoColors(p: Project): Promise<Project> {
  if (!isDesktop || !p.media.some((m) => m.kind === 'video' && !m.color && m.path)) return p;
  const { invoke } = await core();
  const media = await Promise.all(
    p.media.map(async (m): Promise<MediaItem> => {
      if (m.kind !== 'video' || m.color || !m.path) return m;
      const probe = await invoke<Probe>('probe_media', { path: m.path }).catch(() => null);
      const hdr = probe?.hdr;
      return hdr === undefined ? m : { ...m, color: hdr === 'hlg' || hdr === 'pq' ? hdr : ('sdr' as const) };
    }),
  );
  return { ...p, media };
}

export async function runExport(job: FfmpegJob, output: string, onProgress: (p: ExportProgress) => void): Promise<() => void> {
  const { invoke } = await core();
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<ExportProgress>('export-progress', (e) => {
    onProgress(e.payload);
    if (e.payload.done) unlisten();
  });
  invoke('export_video', { job, output }).catch((err) => {
    onProgress({ seconds: 0, done: true, error: String(err), output });
    unlisten();
  });
  return () => {
    invoke('cancel_export').catch(() => undefined);
  };
}

/** Desktop app: files dropped from Explorer arrive with real paths through Tauri. */
let importProgress: ImportProgress | undefined;
/** Where drag-and-drop imports report progress. */
export function setDropProgress(p: ImportProgress) {
  importProgress = p;
}

export async function onDesktopFileDrop(cb: (items: MediaItem[], x: number, y: number) => void): Promise<() => void> {
  if (!isDesktop) return () => undefined;
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent(async (event) => {
    if (event.payload.type !== 'drop') return;
    const dpr = window.devicePixelRatio || 1;
    const { x, y } = event.payload.position;
    cb(await importPaths(event.payload.paths, importProgress), x / dpr, y / dpr);
  });
}

/** The user's Telegram bot token, kept on this computer only. */
export const telegramToken = () => localStorage.getItem('tfs.telegram.token') ?? '';
export const setTelegramToken = (t: string) => (t ? localStorage.setItem('tfs.telegram.token', t.trim()) : localStorage.removeItem('tfs.telegram.token'));

export async function telegramTest(chat: string): Promise<void> {
  if (!isDesktop) throw new Error('Telegram desktop app se bhejta hai');
  const { invoke } = await core();
  await invoke('telegram_test', { token: telegramToken(), chat });
}

export async function telegramSend(chat: string, path: string, caption: string, document = false): Promise<void> {
  if (!isDesktop) throw new Error('Telegram desktop app se bhejta hai');
  const { invoke } = await core();
  await invoke('telegram_send', { token: telegramToken(), chat, path, caption, document });
}

/** Desktop: a fresh cache folder for a clip's AI cutout frames. */
export async function cutoutStart(path: string, tag: string): Promise<string> {
  const { invoke } = await core();
  return invoke<string>('cutout_start', { path, tag });
}

/** Desktop: one AI cutout frame (base64 PNG) into that folder. */
export async function cutoutFrame(dir: string, index: number, png: string): Promise<void> {
  const { invoke } = await core();
  await invoke('cutout_frame', { dir, index, png });
}

/** Desktop (Windows): the speech voices built into Windows, as [name, culture, gender]. */
export async function localVoices(): Promise<[string, string, string][]> {
  if (!isDesktop) throw new Error('Local voice desktop app (Windows) mein chalta hai');
  const { invoke } = await core();
  return invoke<[string, string, string][]>('local_voices');
}

/** Desktop (Windows): speak text with a built-in voice; imports the WAV. */
export async function localTts(text: string, voice: string, speed: number, name: string): Promise<MediaItem[]> {
  const { invoke } = await core();
  const path = await invoke<string>('local_tts', { text, voice, speed, name });
  return importPaths([path]);
}

/** Desktop: save a microphone recording (Downloads/TFS Pro/Recordings); returns its path. */
export async function saveRecording(blob: Blob, name: string): Promise<string> {
  const { invoke } = await core();
  const data = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
  return invoke<string>('save_recording', { data, name, ext });
}

/** Desktop: font families installed on this computer (Font Finder). */
export async function fontFamilies(): Promise<string[]> {
  if (!isDesktop) return [];
  const { invoke } = await core();
  return invoke<string[]>('font_families');
}
