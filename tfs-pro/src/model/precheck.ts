// Pre-export check: warnings with a one-click Fix where one is safe, never blocking the export.
import { Project } from './types';

export interface Check {
  id: string;
  ok: boolean;
  text: string;
  /** What Fix does (shown on the button's hover). */
  fixLabel?: string;
  /** The project with this warning fixed. */
  fix?: (p: Project) => Project;
  /** Only information (e.g. the guide track is left out): nothing to fix or ignore. */
  info?: boolean;
  /** Fixed only one by one (a spelling suggestion can be wrong), never by Fix All. */
  manual?: boolean;
}

/** A misspelt word found by the spell checker (offsets into the clip's text). */
export interface SpellFix {
  clipId: string;
  word: string;
  start: number;
  end: number;
  suggestions: string[];
}

const PLACEHOLDER = ['Apna text likho', 'Add text', 'Title', 'Subtitle', 'Caption box', 'Highlight'];
/** Reels safe zone for text centres (offset from the middle, fraction of the frame). */
export const SAFE = { top: -0.38, bottom: 0.28, side: 0.42 };

/** Replace each misspelt word with its first suggestion (later words first so offsets stay right). */
export function applySpelling(p: Project, fixes: SpellFix[]): Project {
  const byClip = new Map<string, SpellFix[]>();
  for (const f of fixes) if (f.suggestions[0]) byClip.set(f.clipId, [...(byClip.get(f.clipId) ?? []), f]);
  if (!byClip.size) return p;
  return {
    ...p,
    clips: p.clips.map((c) => {
      const list = byClip.get(c.id);
      if (!list || !c.text) return c;
      let t = c.text.text;
      for (const f of [...list].sort((a, b) => b.start - a.start)) {
        if (t.slice(f.start, f.end) !== f.word) continue;
        t = t.slice(0, f.start) + f.suggestions[0] + t.slice(f.end);
      }
      return t === c.text.text ? c : { ...c, text: { ...c.text, text: t } };
    }),
  };
}

export function preExportChecks(p: Project, offlineIds: Set<string> = new Set(), spelling: SpellFix[] = []): Check[] {
  const out: Check[] = [];
  if (p.review && p.review.status !== 'approved')
    out.push({
      id: 'review',
      ok: false,
      text: p.review.status === 'changes'
        ? 'Admin ne changes maange the, abhi approve nahi hua (Team › Review dekho)'
        : 'Ye team project abhi approve nahi hua. Client ko bhejne se pehle approval le lo.',
    });
  if (p.markers.length)
    out.push({
      id: 'markers',
      ok: false,
      text: `${p.markers.length} marker timeline pe baaki hain${p.markers.some((m) => m.label) ? ` ("${p.markers.find((m) => m.label)!.label}")` : ''}. Kaam pending to nahi?`,
      fixLabel: 'Saare markers hatao',
      fix: (q) => ({ ...q, markers: [] }),
    });
  const placeholders = p.clips.filter((c) => c.text && PLACEHOLDER.includes(c.text.text.trim()));
  if (placeholders.length) {
    const ids = new Set(placeholders.map((c) => c.id));
    out.push({
      id: 'placeholder',
      ok: false,
      text: `${placeholders.length} text clip mein abhi default text hai ("${placeholders[0].text!.text}").`,
      fixLabel: 'Default text wale clips hatao',
      fix: (q) => ({ ...q, clips: q.clips.filter((c) => !ids.has(c.id)) }),
    });
  }
  const offline = p.media.filter((m) => (!m.path || offlineIds.has(m.id)) && p.clips.some((c) => c.mediaId === m.id));
  if (offline.length) out.push({ id: 'offline', ok: false, text: `${offline.length} media file ka path nahi mila: ${offline.map((m) => m.name).slice(0, 3).join(', ')}. Media panel mein Relink karo.` });
  if (p.aspect === '9:16') {
    const outside = p.clips.filter((c) => c.text && (c.transform.y < SAFE.top || c.transform.y > SAFE.bottom || Math.abs(c.transform.x) > SAFE.side));
    if (outside.length) {
      const ids = new Set(outside.map((c) => c.id));
      const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
      out.push({
        id: 'safe',
        ok: false,
        text: `${outside.length} text Reels safe zone ke bahar hai (Instagram ke buttons ke neeche chhup sakta hai).`,
        fixLabel: 'Text safe zone ke andar le aao',
        fix: (q) => ({
          ...q,
          clips: q.clips.map((c) =>
            ids.has(c.id) && !c.keyframes?.x?.length && !c.keyframes?.y?.length
              ? { ...c, transform: { ...c.transform, x: clamp(c.transform.x, -SAFE.side, SAFE.side), y: clamp(c.transform.y, SAFE.top, SAFE.bottom) } }
              : c,
          ),
        }),
      });
    }
  }
  const hidden = p.tracks.filter((t) => t.hidden && !t.guide && p.clips.some((c) => c.trackId === t.id));
  if (hidden.length) {
    const ids = new Set(hidden.map((t) => t.id));
    out.push({
      id: 'hidden',
      ok: false,
      text: `${hidden.length} track hidden hai, wo export mein nahi aayega.`,
      fixLabel: 'Track dikhao (export mein aayega)',
      fix: (q) => ({ ...q, tracks: q.tracks.map((t) => (ids.has(t.id) ? { ...t, hidden: false } : t)) }),
    });
  }
  if (spelling.length) {
    const fixable = spelling.filter((s) => s.suggestions[0]);
    out.push({
      id: 'spelling',
      ok: false,
      text: `${spelling.length} spelling galti ho sakti hai: ${spelling.slice(0, 6).map((s) => `"${s.word}"${s.suggestions[0] ? ` → "${s.suggestions[0]}"` : ''}`).join(', ')}`,
      manual: true,
      ...(fixable.length ? { fixLabel: 'Pehla suggestion lagao (pehle Dekho: suggestion galat bhi ho sakta hai)', fix: (q: Project) => applySpelling(q, fixable) } : {}),
    });
  }
  const guides = p.tracks.filter((t) => t.guide && p.clips.some((c) => c.trackId === t.id));
  if (guides.length) out.push({ id: 'guide', ok: true, info: true, text: `Guide track (${guides.map((t) => t.name).join(', ')}) export mein mute rahega.` });
  if (!out.some((c) => !c.ok)) out.push({ id: 'ok', ok: true, text: 'Sab theek: koi warning nahi.' });
  return out;
}

/** Export time estimate from this computer's past exports (seconds of work per second of video per megapixel). */
const RATE_KEY = 'tfs.exportRate';
export interface RateBook { [codec: string]: number }
const DEFAULT_RATE: RateBook = { h264: 0.45, hevc: 1.1, h264_nvenc: 0.12, hevc_nvenc: 0.15, prores4444xq: 0.35, ffv1: 0.5 };

export function loadRates(): RateBook {
  try {
    return { ...DEFAULT_RATE, ...JSON.parse(localStorage.getItem(RATE_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULT_RATE };
  }
}

/** Heavier work per frame: effects, grades, smooth slow motion, masks. */
export function workFactor(p: Project): number {
  let k = 1;
  const pics = p.clips.filter((c) => c.mediaId && !c.disabled);
  const share = (n: number) => (pics.length ? n / pics.length : 0);
  k += 0.6 * share(pics.filter((c) => c.effects?.length).length);
  k += 0.3 * share(pics.filter((c) => c.color).length);
  k += 2.5 * share(pics.filter((c) => c.smooth === 'flow').length);
  k += 0.2 * share(pics.filter((c) => c.mask).length);
  return k;
}

export function estimateSeconds(p: Project, codec: string, width: number, height: number, fps: number, duration: number, rates = loadRates()): number {
  const mp = (width * height) / 1e6;
  return Math.max(2, (rates[codec] ?? DEFAULT_RATE.h264) * duration * mp * (fps / 30) * workFactor(p));
}

/** After an export: remember how fast this computer was (smoothed). */
export function learnRate(p: Project, codec: string, width: number, height: number, fps: number, duration: number, took: number) {
  if (duration < 1 || took < 1) return;
  const rates = loadRates();
  const measured = took / (duration * ((width * height) / 1e6) * (fps / 30) * workFactor(p));
  rates[codec] = rates[codec] ? rates[codec] * 0.5 + measured * 0.5 : measured;
  localStorage.setItem(RATE_KEY, JSON.stringify(rates));
}

export const fmtEta = (s: number) => (s < 60 ? `~${Math.round(s)} sec` : s < 3600 ? `~${Math.round(s / 60)} min` : `~${(s / 3600).toFixed(1)} ghante`);
