// Stock B-roll search results from Pexels, Pixabay and Freepik, in one shape.
// The services answer in their own formats; these parsers are pure so they can be tested offline.

export type StockProvider = 'pexels' | 'pixabay' | 'freepik';
export type StockKind = 'video' | 'image';
export type Orientation = 'portrait' | 'landscape' | 'square' | 'any';

export interface StockFile {
  url: string;
  w: number;
  h: number;
}

export interface StockItem {
  provider: StockProvider;
  id: string;
  kind: StockKind;
  title: string;
  /** Small picture for the results grid. */
  thumb: string;
  /** Short preview to play on hover (videos), if the service gives one. */
  preview?: string;
  w: number;
  h: number;
  duration?: number;
  /** Downloadable sizes. Freepik gives none here: its download link is asked for (and paid) on Add. */
  files: StockFile[];
  author: string;
  page: string;
  /** Paid per download (Freepik). */
  paid?: boolean;
}

export const PROVIDERS: { id: StockProvider; name: string; free: boolean; keyUrl: string }[] = [
  { id: 'pexels', name: 'Pexels', free: true, keyUrl: 'https://www.pexels.com/api/' },
  { id: 'pixabay', name: 'Pixabay', free: true, keyUrl: 'https://pixabay.com/api/docs/' },
  { id: 'freepik', name: 'Freepik', free: false, keyUrl: 'https://www.freepik.com/api' },
];

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** "00:01:05" or 65 → seconds. */
export function parseDuration(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string' || !v) return undefined;
  const parts = v.split(':').map(Number);
  if (parts.some((x) => !Number.isFinite(x))) return undefined;
  return parts.reduce((s, x) => s * 60 + x, 0);
}

export function orientationOf(w: number, h: number): Exclude<Orientation, 'any'> {
  if (!w || !h) return 'landscape';
  const r = w / h;
  return r < 0.9 ? 'portrait' : r > 1.1 ? 'landscape' : 'square';
}

export function parsePexels(json: unknown, kind: StockKind): StockItem[] {
  const j = obj(json);
  if (kind === 'video') {
    return arr(j.videos).map((x) => {
      const v = obj(x);
      const files = arr(v.video_files)
        .map(obj)
        .filter((f) => str(f.link) && (str(f.file_type) === 'video/mp4' || !f.file_type))
        .map((f) => ({ url: str(f.link), w: num(f.width), h: num(f.height) }));
      const small = files.filter((f) => f.w && f.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      return {
        provider: 'pexels' as const, id: String(v.id), kind, title: titleFromUrl(str(v.url)),
        thumb: str(v.image), preview: small?.url, w: num(v.width), h: num(v.height), duration: num(v.duration),
        files, author: str(obj(v.user).name), page: str(v.url),
      };
    });
  }
  return arr(j.photos).map((x) => {
    const p = obj(x);
    const src = obj(p.src);
    const w = num(p.width);
    const h = num(p.height);
    const files: StockFile[] = [{ url: str(src.original), w, h }];
    if (src.large2x) files.push({ url: str(src.large2x), w: Math.round(w * Math.min(1, 1880 / Math.max(w, h))), h: Math.round(h * Math.min(1, 1880 / Math.max(w, h))) });
    return {
      provider: 'pexels' as const, id: String(p.id), kind, title: str(p.alt) || titleFromUrl(str(p.url)),
      thumb: str(src.medium) || str(src.small), w, h, files: files.filter((f) => f.url), author: str(p.photographer), page: str(p.url),
    };
  });
}

export function parsePixabay(json: unknown, kind: StockKind): StockItem[] {
  const j = obj(json);
  return arr(j.hits).map((x) => {
    const v = obj(x);
    if (kind === 'video') {
      const sizes = obj(v.videos);
      const files = ['large', 'medium', 'small', 'tiny']
        .map((k) => obj(sizes[k]))
        .filter((f) => str(f.url))
        .map((f) => ({ url: str(f.url), w: num(f.width), h: num(f.height) }));
      const big = files[0] ?? { w: 0, h: 0 };
      const thumb = str(obj(sizes.medium).thumbnail) || str(obj(sizes.small).thumbnail) || `https://i.vimeocdn.com/video/${str(v.picture_id)}_640x360.jpg`;
      return {
        provider: 'pixabay' as const, id: String(v.id), kind, title: str(v.tags), thumb,
        preview: files[files.length - 1]?.url, w: big.w, h: big.h, duration: num(v.duration), files, author: str(v.user), page: str(v.pageURL),
      };
    }
    const w = num(v.imageWidth);
    const h = num(v.imageHeight);
    const files = [{ url: str(v.largeImageURL), w: Math.round(w * Math.min(1, 1280 / Math.max(w, h))), h: Math.round(h * Math.min(1, 1280 / Math.max(w, h))) }];
    return {
      provider: 'pixabay' as const, id: String(v.id), kind, title: str(v.tags), thumb: str(v.webformatURL) || str(v.previewURL),
      w, h, files: files.filter((f) => f.url), author: str(v.user), page: str(v.pageURL),
    };
  });
}

export function parseFreepik(json: unknown, kind: StockKind): StockItem[] {
  const j = obj(json);
  return arr(j.data).map((x) => {
    const v = obj(x);
    if (kind === 'video') {
      const thumbs = arr(v.thumbnails).map(obj);
      const previews = arr(v.previews).map(obj);
      const t = thumbs.sort((a, b) => num(b.width) - num(a.width))[0] ?? {};
      const [aw, ah] = str(v.aspect_ratio).split(':').map(Number);
      return {
        provider: 'freepik' as const, id: String(v.id), kind, title: str(v.name) || str(v.title), thumb: str(t.url),
        preview: str(previews[0]?.url) || undefined, w: aw || num(t.width), h: ah || num(t.height),
        duration: parseDuration(v.duration), files: [], author: str(obj(v.author).name), page: str(v.url), paid: true,
      };
    }
    const img = obj(obj(v.image).source);
    const [w, h] = str(img.size).split('x').map(Number);
    return {
      provider: 'freepik' as const, id: String(v.id), kind, title: str(v.title), thumb: str(img.url),
      w: w || 0, h: h || 0, files: [], author: str(obj(v.author).name), page: str(v.url), paid: true,
    };
  });
}

/** "https://www.pexels.com/video/a-man-surfing-123/" → "a man surfing". */
function titleFromUrl(u: string): string {
  const m = u.match(/\/(?:video|photo)\/([^/]+?)-?\d*\/?$/);
  return m ? m[1].replace(/-/g, ' ').trim() : '';
}

/**
 * The file to download for a frame of `frameW` x `frameH`: the smallest one that still covers the frame
 * (no wasted 4K for a 1080p reel), else the biggest there is.
 */
export function pickFile(item: StockItem, frameW: number, frameH: number): StockFile | undefined {
  const files = item.files.filter((f) => f.url);
  if (!files.length) return undefined;
  const sized = files.filter((f) => f.w && f.h);
  if (!sized.length) return files[0];
  // How much of the frame the file covers when it fills it.
  const covers = (f: StockFile) => Math.max(frameW / f.w, frameH / f.h) <= 1.0001;
  const ok = sized.filter(covers).sort((a, b) => a.w * a.h - b.w * b.h);
  return ok[0] ?? sized.sort((a, b) => b.w * b.h - a.w * a.h)[0];
}

/** File name to save a stock item as (stable, so the same clip is not downloaded twice). */
export function stockFileName(item: StockItem, url: string): string {
  const ext = (url.split('?')[0].match(/\.(mp4|mov|webm|jpe?g|png|webp)$/i)?.[1] ?? (item.kind === 'video' ? 'mp4' : 'jpg')).toLowerCase();
  const words = item.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 5).join('-');
  return `${item.provider}-${item.id}${words ? `-${words}` : ''}.${ext}`;
}

/** Search address for a service. */
export function searchUrl(provider: StockProvider, kind: StockKind, q: string, o: Orientation, key: string, page = 1): { url: string; headers: [string, string][] } {
  const query = encodeURIComponent(q.trim());
  const per = 24;
  if (provider === 'pexels') {
    const orient = o === 'any' ? '' : `&orientation=${o}`;
    const base = kind === 'video' ? 'https://api.pexels.com/videos/search' : 'https://api.pexels.com/v1/search';
    return { url: `${base}?query=${query}&per_page=${per}&page=${page}${orient}`, headers: [['Authorization', key]] };
  }
  if (provider === 'pixabay') {
    const orient = kind === 'image' && o !== 'any' && o !== 'square' ? `&orientation=${o === 'portrait' ? 'vertical' : 'horizontal'}` : '';
    const base = kind === 'video' ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/';
    return { url: `${base}?key=${encodeURIComponent(key)}&q=${query}&per_page=${per}&page=${page}&safesearch=true${kind === 'image' ? '&image_type=photo' : ''}${orient}`, headers: [] };
  }
  const orient = o === 'any' ? '' : `&filters[orientation][${o}]=1`;
  const base = kind === 'video' ? 'https://api.freepik.com/v1/videos' : 'https://api.freepik.com/v1/resources';
  const type = kind === 'image' ? '&filters[content_type][photo]=1' : '';
  return { url: `${base}?term=${query}&limit=${per}&page=${page}${type}${orient}`, headers: [['x-freepik-api-key', key], ['Accept-Language', 'en-US']] };
}

export function parseResults(provider: StockProvider, kind: StockKind, json: unknown, o: Orientation): StockItem[] {
  const items = provider === 'pexels' ? parsePexels(json, kind) : provider === 'pixabay' ? parsePixabay(json, kind) : parseFreepik(json, kind);
  // Pixabay videos cannot be filtered by orientation in the search, so filter here.
  return o === 'any' ? items : items.filter((i) => !i.w || !i.h || orientationOf(i.w, i.h) === o);
}

/** A readable reason from a service's error answer. */
export function stockError(provider: StockProvider, status: number, body: string): string {
  const name = PROVIDERS.find((p) => p.id === provider)?.name ?? provider;
  if (status === 401 || status === 403) return `${name} key galat hai ya allowed nahi (Settings › API keys)`;
  if (status === 429) return `${name}: limit poori ho gayi, thodi der baad try karo`;
  let msg = body.slice(0, 160);
  try {
    const j = JSON.parse(body);
    msg = j.message ?? j.error ?? j.detail ?? msg;
  } catch {
    // plain text
  }
  return `${name} ${status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`;
}

/**
 * TFS library: the agency's own B-roll folder. A file matches when every search word is in its
 * name or folder names (folders work as tags: "Food/Chai/pour 01.mp4"). Best matches first.
 */
export function libraryMatches(paths: string[], root: string, q: string): string[] {
  const words = q.toLowerCase().split(/[^a-z0-9ऀ-ॿ]+/).filter(Boolean);
  const rel = (p: string) => (p.startsWith(root) ? p.slice(root.length) : p).toLowerCase();
  const scored = paths.map((p) => {
    const r = rel(p);
    const tokens = r.split(/[^a-z0-9ऀ-ॿ]+/).filter(Boolean);
    let score = 0;
    for (const w of words) {
      if (tokens.includes(w)) score += 2;
      else if (tokens.some((t) => t.startsWith(w))) score += 1;
      else return { p, score: -1 };
    }
    return { p, score };
  });
  return scored.filter((s) => s.score >= 0).sort((a, b) => b.score - a.score || a.p.localeCompare(b.p)).map((s) => s.p);
}
