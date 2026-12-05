// Background work for imported media: thumbnails and preview proxies.
// The project only stores paths; everything here is rebuilt (or read from the disk cache) after a reload.
import { getState, MediaCache, setState } from '../store';
import { MediaItem } from '../model/types';
import { buildProxy, ffmpegThumb, isDesktop, makeThumb, needsProxy, onProxyProgress } from './platform';

const started = new Set<string>();
const queue: MediaItem[] = [];
let running = 0;
const PROXY_JOBS = 2;

function patch(id: string, p: Partial<MediaCache>) {
  setState((s) => ({
    mediaCache: { ...s.mediaCache, [id]: { ...(s.mediaCache[id] ?? { proxy: 'none', pct: 0 }), ...p } },
  }));
}

/** The URL the preview should play for this media: the proxy when it has one. */
export function previewUrl(m: MediaItem, cache: MediaCache | undefined): string {
  return cache?.proxyUrl ?? m.url;
}

/** True while the preview has to wait for a proxy (the original will not play in the webview). */
export function waitingForProxy(m: MediaItem, cache: MediaCache | undefined): boolean {
  // 8-bit H.264 (e.g. 4K) plays as it is; the proxy only makes it smoother.
  if (!isDesktop || m.playable) return false;
  if (!cache) return !!m.needsProxy;
  return cache.proxy === 'waiting' || cache.proxy === 'making';
}

async function thumbFor(m: MediaItem, url: string) {
  if (m.thumb || getState().mediaCache[m.id]?.thumb) return;
  const thumb = await makeThumb(url, m.kind, m.duration);
  if (thumb) patch(m.id, { thumb });
}

// Desktop video thumbnails come from FFmpeg (fast, any codec), a few at a time.
const thumbQueue: MediaItem[] = [];
let thumbsRunning = 0;
function pumpThumbs() {
  while (thumbsRunning < 3 && thumbQueue.length) {
    const m = thumbQueue.shift()!;
    thumbsRunning++;
    ffmpegThumb(m)
      .then((thumb) => (thumb ? patch(m.id, { thumb }) : m.playable ? thumbFor(m, m.url) : undefined))
      .finally(() => {
        thumbsRunning--;
        pumpThumbs();
      });
  }
}

/** Clips already on the timeline get their proxy first, then the rest in import order. */
function nextJob(): MediaItem | undefined {
  if (!queue.length) return undefined;
  const used = new Set(getState().project.clips.map((c) => c.mediaId));
  const i = Math.max(0, queue.findIndex((m) => used.has(m.id)));
  return queue.splice(i, 1)[0];
}

function pump() {
  while (running < PROXY_JOBS && queue.length) {
    const m = nextJob()!;
    running++;
    patch(m.id, { proxy: 'making' });
    buildProxy(m)
      .then(async (url) => {
        patch(m.id, { proxy: 'ready', proxyUrl: url, pct: 100 });
        if (!getState().mediaCache[m.id]?.thumb) await thumbFor(m, url);
      })
      .catch(() => {
        patch(m.id, { proxy: 'failed' });
        return thumbFor(m, m.url);
      })
      .finally(() => {
        running--;
        pump();
      });
  }
}

/** Older projects have no needsProxy flag: ask ffprobe once. */
async function decideProxy(m: MediaItem): Promise<boolean> {
  if (m.needsProxy !== undefined || m.kind !== 'video') return !!m.needsProxy;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return needsProxy(await invoke('probe_media', { path: m.path }));
  } catch {
    return false;
  }
}

/** Start thumbnails and proxies for media that has none yet. Safe to call on every project change. */
export function processMedia(media: MediaItem[]) {
  for (const m of media) {
    if (started.has(m.id) || !m.url) continue;
    started.add(m.id);
    if (!isDesktop || !m.path || m.kind !== 'video') {
      void thumbFor(m, m.url);
      continue;
    }
    if (!m.thumb) {
      thumbQueue.push(m);
      pumpThumbs();
    }
    void decideProxy(m).then((need) => {
      if (!need) return;
      patch(m.id, { proxy: 'waiting', pct: 0 });
      queue.push(m);
      pump();
    });
  }
}

/** Proxy progress from the backend lands on every media item with that path. */
export function listenProxyProgress(): Promise<() => void> {
  return onProxyProgress((path, pct) => {
    for (const m of getState().project.media) if (m.path === path) patch(m.id, { pct });
  });
}

/** Thumbnail to show for a media item. */
export function thumbOf(m: MediaItem, cache: MediaCache | undefined): string | undefined {
  return m.thumb ?? cache?.thumb;
}
