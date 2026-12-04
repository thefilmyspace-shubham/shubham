// Everything that differs between the desktop app (Tauri) and the browser preview lives here.
import { MediaItem, MediaKind, Project, uid } from '../model/types';
import type { FfmpegJob } from '../model/export';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const VIDEO = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mxf', 'mts'];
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
}

/** Read duration and size from the file using a hidden media element. */
function probeElement(url: string, kind: MediaKind): Promise<Partial<Probe>> {
  return new Promise((resolve) => {
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight, duration: 0 });
      img.onerror = () => resolve({});
      img.src = url;
      return;
    }
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    el.muted = true;
    el.onloadedmetadata = () => {
      const v = el as HTMLVideoElement;
      resolve({ duration: el.duration, width: v.videoWidth || 0, height: v.videoHeight || 0 });
    };
    el.onerror = () => resolve({});
    el.src = url;
  });
}

/** A small JPEG of the frame at about one third of the clip. */
export function makeThumb(url: string, kind: MediaKind, duration: number): Promise<string | undefined> {
  if (kind === 'audio') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const draw = (src: CanvasImageSource, w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = Math.max(1, Math.round((160 * h) / Math.max(1, w)));
      const ctx = c.getContext('2d');
      if (!ctx) return resolve(undefined);
      ctx.drawImage(src, 0, 0, c.width, c.height);
      try {
        resolve(c.toDataURL('image/jpeg', 0.7));
      } catch {
        resolve(undefined);
      }
    };
    if (kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => draw(img, img.naturalWidth, img.naturalHeight);
      img.onerror = () => resolve(undefined);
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
    v.onerror = () => resolve(undefined);
    setTimeout(() => resolve(undefined), 8000);
    v.src = url;
  });
}

async function finishItem(name: string, path: string, url: string, kind: MediaKind, probe: Partial<Probe>): Promise<MediaItem> {
  const el = await probeElement(url, kind);
  const duration = probe.duration || el.duration || 0;
  const item: MediaItem = {
    id: uid('med'),
    name,
    kind,
    path,
    url,
    duration: Number.isFinite(duration) ? duration : 0,
    width: probe.width || el.width || 0,
    height: probe.height || el.height || 0,
    fps: probe.fps || 30,
    hasAudio: probe.has_audio ?? kind !== 'image',
  };
  item.thumb = await makeThumb(url, kind, item.duration);
  return item;
}

/** Ask for files and return them as media items. */
export async function pickMedia(): Promise<MediaItem[]> {
  if (isDesktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({
      multiple: true,
      filters: [{ name: 'Media', extensions: [...VIDEO, ...AUDIO, ...IMAGE] }],
    });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    return importPaths(paths);
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'video/*,audio/*,image/*';
    input.onchange = async () => resolve(await importFiles(Array.from(input.files ?? [])));
    input.click();
  });
}

export async function importPaths(paths: string[]): Promise<MediaItem[]> {
  const { invoke, convertFileSrc } = await core();
  const out: MediaItem[] = [];
  for (const path of paths) {
    const name = path.split(/[\\/]/).pop() ?? path;
    const kind = kindOf(name);
    if (!kind) continue;
    let probe: Partial<Probe> = {};
    try {
      probe = await invoke<Probe>('probe_media', { path });
    } catch {
      // FFmpeg missing: fall back to what the webview can read.
    }
    out.push(await finishItem(name, path, convertFileSrc(path), kind, probe));
  }
  return out;
}

/** Browser preview: files dropped or picked become blob: URLs. */
export async function importFiles(files: File[]): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const file of files) {
    const kind = kindOf(file.name);
    if (!kind) continue;
    // In the desktop app a dropped File carries its real path.
    const path = (file as File & { path?: string }).path ?? '';
    out.push(await finishItem(file.name, path, URL.createObjectURL(file), kind, {}));
  }
  return out;
}

/** After loading a project, rebuild preview URLs from the saved paths. */
export async function relinkUrls(p: Project): Promise<Project> {
  if (!isDesktop) return { ...p, media: p.media.map((m) => ({ ...m, url: m.url.startsWith('blob:') ? '' : m.url })) };
  const { convertFileSrc } = await core();
  return { ...p, media: p.media.map((m) => ({ ...m, url: m.path ? convertFileSrc(m.path) : '' })) };
}

const serialize = (p: Project) => JSON.stringify({ ...p, media: p.media.map((m) => ({ ...m, url: '' })) });

export async function autosave(p: Project): Promise<void> {
  if (isDesktop) {
    const { invoke } = await core();
    await invoke('autosave', { id: p.id, json: serialize(p) });
  } else {
    localStorage.setItem('tfs.autosave', serialize(p));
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

/** Save As / Save to a .tfsproj file. Returns the path, or null when cancelled or in the browser. */
export async function saveProjectFile(p: Project, path: string | null): Promise<string | null> {
  const json = serialize(p);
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
export async function onDesktopFileDrop(cb: (items: MediaItem[], x: number, y: number) => void): Promise<() => void> {
  if (!isDesktop) return () => undefined;
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent(async (event) => {
    if (event.payload.type !== 'drop') return;
    const dpr = window.devicePixelRatio || 1;
    const { x, y } = event.payload.position;
    cb(await importPaths(event.payload.paths), x / dpr, y / dpr);
  });
}
