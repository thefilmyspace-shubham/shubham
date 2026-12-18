// Editor commands shared by buttons, menus and keyboard shortcuts.
import { commit, getState, redo, setState, toast, undo } from './store';
import {
  addMedia, addText, clipEnd, deleteClips, deleteSide, FRAME, freezeAt, mainTrack, moveClip, projectDuration, separateAudio, splitAt,
  withLinked,
} from './model/timeline';
import { Clip, MediaItem, Project, Track, TransitionType, uid } from './model/types';
import { fmtShort } from './lib/time';
import { canTransition, maxTransition, previousClip, transitionLength, TRANSITIONS } from './model/transitions';
import { Action } from './lib/keymap';
import { BEAT_PRESETS, BeatPreset, beatsOnTimeline, copyRhythm, cutToBeats, Density, punchClip, shotLengths } from './model/beats';
import { captionModels, cancelCaptions, detectBeats, downloadCaptionModel, fileUrl, isDesktop, onCaptionsProgress, saveTextFile, transcribe, PEAKS_PER_SEC, waveform, ImportProgress, missingFiles, openProjectFile, pickFolder, pickMedia, pickReplacement, saveProjectFile, sceneCuts, listMedia } from './lib/platform';
import { matchByName, searchRoot } from './model/relink';
import { resetMedia } from './lib/media';
import { duckKeyframes, speechRanges, VoiceSource } from './model/ducking';
import {
  applyCaptions, CAPTION_LANGS, CaptionOptions, DEFAULT_CAPTIONS, groupWords, removeCaptions, soundClips, styleAllCaptions, timelineWords, toSrt, usedRanges, Word,
} from './model/captions';
import {
  addBin, allBins, binName, childBins, deleteMedia, deletePlan, freeBinName, inBin, joinBin, moveBin, mediaIn, moveMediaTo, parentBin,
} from './model/bins';
import { adoptProject, currentClient, newProjectHere, persistProject, tally } from './home';

const settings = () => getState().settings;

export function seek(t: number) {
  const max = projectDuration(getState().project);
  setState({ playhead: Math.max(0, Math.min(max, t)) });
}

export function togglePlay() {
  const s = getState();
  const end = projectDuration(s.project);
  if (!s.playing && s.playhead >= end - 0.01) setState({ playhead: 0 });
  setState({ playing: !s.playing && end > 0 });
}

export function addMediaItems(items: MediaItem[]) {
  if (!items.length) return;
  // Imports land in the folder open in the Media panel; picked folders stay folders inside it.
  const base = getState().mediaBin;
  const placed = items.map((m) => ({ ...m, bin: joinBin(base, m.bin ?? '') || undefined }));
  commit((p) => ({ ...p, media: [...p.media, ...placed] }));
  const heavy = items.filter((m) => m.needsProxy).length;
  const folders = new Set(items.filter((m) => m.bin).map((m) => m.bin!.split('/')[0]));
  const where = folders.size ? ` · folder: ${[...folders].slice(0, 2).join(', ')}${folders.size > 2 ? '…' : ''}` : '';
  toast(`${items.length} file import hui${where}` + (heavy ? ` · ${heavy} ka preview proxy ban raha hai` : ''));
}

// Media panel folders and selection.

export const openBin = (bin: string) => setState({ mediaBin: bin, mediaSelection: [] });

/** Click = only this, Ctrl = add/remove, Shift = range (in the order shown). */
export function selectMediaCard(key: string, mode: 'only' | 'toggle' | 'range', order: string[]) {
  const sel = getState().mediaSelection;
  let next: string[];
  if (mode === 'toggle') next = sel.includes(key) ? sel.filter((k) => k !== key) : [...sel, key];
  else if (mode === 'range' && sel.length) {
    const a = order.indexOf(sel[sel.length - 1]);
    const b = order.indexOf(key);
    next = a < 0 || b < 0 ? [key] : [...new Set([...sel, ...order.slice(Math.min(a, b), Math.max(a, b) + 1)])];
  } else next = [key];
  setState({ mediaSelection: next, selection: [] });
}

const split2 = (keys: string[]) => ({
  ids: keys.filter((k) => k.startsWith('m:')).map((k) => k.slice(2)),
  bins: keys.filter((k) => k.startsWith('b:')).map((k) => k.slice(2)),
});

/** Delete key / button: ask first if any of it is on the timeline. */
export function askDeleteMedia(keys = getState().mediaSelection) {
  const { ids, bins } = split2(keys);
  if (!ids.length && !bins.length) return;
  const plan = deletePlan(getState().project, ids, bins);
  if (plan.clips.length) setState({ mediaConfirm: { ids, bins, media: plan.media.length, clips: plan.clips.length } });
  else confirmDeleteMedia(ids, bins);
}

export function confirmDeleteMedia(ids: string[], bins: string[]) {
  const plan = deletePlan(getState().project, ids, bins);
  commit((p) => deleteMedia(p, ids, bins), { mediaSelection: [], mediaConfirm: null, selection: [] });
  const what = [plan.media.length ? `${plan.media.length} media` : '', bins.length ? `${bins.length} folder` : ''].filter(Boolean).join(' + ');
  toast(`${what} hataya${plan.clips.length ? ` (${plan.clips.length} clip timeline se bhi)` : ''} · Ctrl+Z se wapas`);
}

export function newMediaFolder(): string {
  const s = getState();
  const bin = joinBin(s.mediaBin, freeBinName(s.project, s.mediaBin));
  commit((p) => addBin(p, bin));
  return bin;
}

export function renameMediaFolder(bin: string, name: string) {
  const clean = name.replace(/[\\/]/g, '-').trim();
  if (!clean || clean === binName(bin)) return;
  const to = joinBin(parentBin(bin), clean);
  if (allBins(getState().project).includes(to)) return toast(`"${clean}" naam ka folder pehle se hai`);
  commit((p) => moveBin(p, bin, to), { mediaSelection: [] });
}

/** Drop media cards (and folders) onto a folder. */
export function moveMediaKeys(keys: string[], bin: string) {
  const { ids, bins } = split2(keys);
  commit((p) => {
    let q = moveMediaTo(p, ids, bin);
    for (const b of bins) q = moveBin(q, b, joinBin(bin, binName(b)));
    return q;
  }, { mediaSelection: [] });
  toast(`${ids.length + bins.length} item "${bin ? binName(bin) : 'Media'}" mein gaye`);
}

/** Media behind a set of cards (folders give everything inside them). */
export function mediaForKeys(keys: string[]): MediaItem[] {
  const p = getState().project;
  const { ids, bins } = split2(keys);
  return p.media.filter((m) => ids.includes(m.id) || bins.some((b) => inBin(m.bin ?? '', b)));
}

/** Progress for the import bar; updates are throttled to one per animation frame. */
let pending: { done: number; total: number } | null = null;
export const importProgress: ImportProgress = (done, total) => {
  const first = !pending;
  pending = { done, total };
  if (first)
    requestAnimationFrame(() => {
      if (pending) setState({ importing: pending });
      pending = null;
    });
};

export function endImport() {
  pending = null;
  setState({ importing: null });
}

async function importWith(pick: (p: ImportProgress) => Promise<MediaItem[]>) {
  let started = false;
  try {
    const items = await pick((d, t) => {
      started = true;
      importProgress(d, t);
    });
    endImport();
    if (items.length) addMediaItems(items);
    else if (started) toast('Koi video, photo ya audio file nahi mili');
  } catch (e) {
    pending = null;
    setState({ importing: null });
    toast(`Import nahi hua: ${String(e)}`);
  }
}

/**
 * A file moved: ask where it is now. Other offline files that sit in that same new folder
 * under their old names are relinked too (a whole shoot folder moved at once).
 */
export async function relinkMedia(id: string) {
  const s = getState();
  const m = s.project.media.find((x) => x.id === id);
  if (!m) return;
  const path = await pickReplacement(m.name);
  if (!path) return;
  const sep = path.includes('\\') ? '\\' : '/';
  const dir = path.slice(0, path.lastIndexOf(sep) + 1);
  const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const others = s.project.media.filter((x) => x.id !== id && s.mediaCache[x.id]?.offline);
  const tries = others.map((x) => dir + base(x.path));
  const gone = await missingFiles(tries);
  const moves = new Map<string, string>([[id, path]]);
  others.forEach((x, i) => !gone[i] && moves.set(x.id, tries[i]));
  // The rest may be in sibling folders (Day 1, Day 2…): look by file name one folder up, sub-folders too.
  const still = others.filter((x) => !moves.has(x.id));
  const root = still.length ? searchRoot(path) : null;
  if (root) {
    const found = await listMedia([root]);
    matchByName(still.map((x) => x.path), found).forEach((p, i) => p && moves.set(still[i].id, p));
  }
  const urls = new Map<string, string>();
  for (const [mid, p] of moves) urls.set(mid, await fileUrl(p));
  resetMedia([...moves.keys()]);
  commit((p) => ({
    ...p,
    media: p.media.map((x) => (moves.has(x.id) ? { ...x, path: moves.get(x.id)!, url: urls.get(x.id)!, thumb: undefined } : x)),
  }));
  toast(moves.size > 1 ? `${moves.size} files relink ho gayi` : `${m.name} relink ho gayi`);
}

/**
 * Where a transition goes: into the selected clip, or else the cut on the main track nearest the playhead.
 */
function transitionTarget(): Clip | undefined {
  const s = getState();
  const p = s.project;
  if (s.selection.length === 1) {
    const c = p.clips.find((x) => x.id === s.selection[0]);
    if (c && canTransition(p, c)) return c;
  }
  const main = mainTrack(p);
  const cuts = p.clips.filter((c) => c.trackId === main.id && previousClip(p, c) && canTransition(p, c));
  return cuts.sort((a, b) => Math.abs(a.start - s.playhead) - Math.abs(b.start - s.playhead))[0];
}

export function applyTransition(type: TransitionType, everywhere = false) {
  tally('transition');
  const p = getState().project;
  const name = TRANSITIONS.find((t) => t.type === type)?.name ?? type;
  if (everywhere) {
    const main = mainTrack(p);
    const ids = p.clips.filter((c) => c.trackId === main.id && previousClip(p, c) && canTransition(p, c)).map((c) => c.id);
    if (!ids.length) return toast('Main track pe koi cut nahi hai');
    commit((q) => ({
      ...q,
      clips: q.clips.map((c) => (ids.includes(c.id) ? { ...c, transition: { type, duration: Math.min(c.transition?.duration ?? transitionLength(type), maxTransition(q, c)) } } : c)),
    }));
    return toast(`${name}: ${ids.length} cuts pe laga`);
  }
  const target = transitionTarget();
  if (!target) return toast('Pehle do clips timeline pe saath mein rakho, ya ek clip select karo');
  commit(
    (q) => ({
      ...q,
      clips: q.clips.map((c) => (c.id === target.id ? { ...c, transition: { type, duration: Math.min(c.transition?.duration ?? transitionLength(type), maxTransition(q, c)) } } : c)),
    }),
    { selection: [target.id] },
  );
  toast(`${name} laga: ${fmtShort(target.start)} wale cut pe`);
}

/** Edit for a new transition length (used live while dragging the slider). */
export const withTransitionDuration = (id: string, duration: number) => (q: Project): Project => ({
  ...q,
  clips: q.clips.map((c) => (c.id === id && c.transition ? { ...c, transition: { ...c.transition, duration: Math.max(0.1, Math.min(duration, maxTransition(q, c))) } } : c)),
});

export function removeTransition(id: string) {
  commit((q) => ({ ...q, clips: q.clips.map((c) => (c.id === id ? { ...c, transition: undefined } : c)) }));
}

/** Import opens in the client's footage folder when the Client Kit has one. */
const kitFolder = () => currentClient()?.kit.mediaFolder;
export const importMedia = () => importWith((pr) => pickMedia(pr, kitFolder()));
export const importFolder = () => importWith((pr) => pickFolder(pr, kitFolder()));

export function addToTimeline(media: MediaItem, trackId?: string, at?: number) {
  tally('addClip');
  let created = '';
  commit((p, s) => {
    const r = addMedia(p, media, at ?? s.playhead, settings(), trackId);
    created = r.clipId;
    return r.project;
  });
  if (created) setState({ selection: [created] });
}

/**
 * Drop media at a screen point. Over a timeline lane it lands at that time and track;
 * anywhere else it only stays in the media bin.
 */
export function dropOnTimeline(items: MediaItem[], clientX: number, clientY: number) {
  const lane = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest('[data-track]') as HTMLElement | null;
  const body = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest('.tl-body');
  if (!lane && !body) return;
  const s = getState();
  const ref = (lane ?? document.querySelector('[data-track]')) as HTMLElement | null;
  if (!ref) return;
  let t = Math.max(0, (clientX - ref.getBoundingClientRect().left) / s.zoom);
  const track = lane ? s.project.tracks.find((x) => x.id === lane.dataset.track) : undefined;
  const created: string[] = [];
  for (const m of items) {
    commit((p) => {
      const main = mainTrack(p);
      const want = m.kind === 'audio' ? 'audio' : 'video';
      const target = track && track.kind === want ? track.id : undefined;
      const r = addMedia(p, m, t, settings(), target);
      created.push(r.clipId);
      // On a magnetic main track, insert where it was dropped instead of at the end.
      if ((target ?? main.id) === main.id && m.kind !== 'audio' && settings().magnet) {
        return moveClip(r.project, r.clipId, t, main.id, settings());
      }
      return r.project;
    });
    const c = getState().project.clips.find((x) => x.id === created[created.length - 1]);
    if (c) t = clipEnd(c);
  }
  if (created.length) setState({ selection: created });
}

export function addTextClip(text = 'Apna text likho', style?: Partial<NonNullable<Clip['text']>>) {
  tally('text');
  let created = '';
  commit((p, s) => {
    const r = addText(p, s.playhead, text);
    created = r.clipId;
    if (!style) return r.project;
    return { ...r.project, clips: r.project.clips.map((c) => (c.id === created ? { ...c, text: { ...c.text!, ...style } } : c)) };
  });
  setState({ selection: [created], tab: 'text' });
}

export function split() {
  tally('split');
  const s = getState();
  let created: string[] = [];
  commit((p) => {
    const r = splitAt(p, s.playhead, s.selection, settings());
    created = r.created;
    return r.project;
  });
  if (!created.length) toast('Playhead kisi clip ke upar nahi hai');
}

/** Blade tool: cut the clicked clip (and its linked audio) at time t; with all=true, every track. */
export function bladeCut(clipId: string, t: number, all = false) {
  tally('blade');
  const s = getState();
  const fps = s.project.fps;
  const at = Math.round(t * fps) / fps;
  let created: string[] = [];
  commit((p) => {
    const r = splitAt(p, at, all ? [] : [clipId], settings());
    created = r.created;
    return r.project;
  });
  if (!created.length) toast('Yahan cut nahi ho sakta (clip ka kinara ya track locked)');
}

/** Clip starts and ends: where Up / Down jump to. */
function editPoints(): number[] {
  const p = getState().project;
  const pts = new Set<number>([0]);
  for (const c of p.clips) {
    pts.add(c.start);
    pts.add(clipEnd(c));
  }
  return [...pts].sort((a, b) => a - b);
}

function jumpEdit(dir: 1 | -1) {
  const s = getState();
  const eps = 0.5 / s.project.fps;
  const pts = editPoints();
  const t = dir > 0 ? pts.find((x) => x > s.playhead + eps) : [...pts].reverse().find((x) => x < s.playhead - eps);
  if (t !== undefined) seek(t);
}

/** Zoom so the whole project fits the visible timeline. */
export function zoomFit() {
  const s = getState();
  const el = document.querySelector('.tl-body') as HTMLElement | null;
  const visible = Math.max(200, (el?.clientWidth ?? 1000) - 132 - 40);
  const dur = Math.max(1, projectDuration(s.project));
  setState({ zoom: Math.max(4, Math.min(600, visible / dur)) });
  if (el) el.scrollLeft = 0;
}

function detachSelected() {
  const s = getState();
  const ids = s.project.clips.filter((c) => s.selection.includes(c.id) && !c.text && c.volume > 0).map((c) => c.id);
  const videos = ids.filter((id) => {
    const c = s.project.clips.find((x) => x.id === id)!;
    return s.project.media.find((m) => m.id === c.mediaId)?.kind === 'video';
  });
  if (!videos.length) return toast('Pehle video clip select karo');
  for (const id of videos) detachAudio(id);
}

/** The clip the toolbar acts on: a selected clip under the playhead, else the main-track clip there. */
function targetClip(kind?: (c: Clip) => boolean): Clip | undefined {
  const s = getState();
  const t = s.playhead;
  const ok = (c: Clip) => (!kind || kind(c)) && !s.project.tracks.find((x) => x.id === c.trackId)?.locked;
  const under = (c: Clip) => t >= c.start - 1e-6 && t <= clipEnd(c) + 1e-6;
  return (
    s.project.clips.find((c) => s.selection.includes(c.id) && under(c) && ok(c)) ??
    s.project.clips.find((c) => s.selection.includes(c.id) && ok(c)) ??
    s.project.clips.find((c) => c.trackId === mainTrack(s.project).id && under(c) && ok(c))
  );
}

const isVideo = (c: Clip) => getState().project.media.find((m) => m.id === c.mediaId)?.kind === 'video';

/** CapCut Freeze: a 3 s still of the frame under the playhead. */
export function freezeFrame() {
  tally('freeze');
  const c = targetClip(isVideo);
  if (!c) return toast('Freeze ke liye video clip pe playhead rakho');
  let made: string | null = null;
  commit((p) => {
    const r = freezeAt(p, c.id, getState().playhead, settings());
    made = r.clipId;
    return r.project;
  });
  if (made) setState({ selection: [made] });
  toast(made ? 'Freeze frame: 3 sec (kinara kheench ke chhota / bada karo)' : 'Yahan freeze nahi ho sakta');
}

/** Selected picture clips (or the one under the playhead). */
function pictureTargets(): string[] {
  const s = getState();
  const pic = (c: Clip) => !!c.text || ['video', 'image'].includes(s.project.media.find((m) => m.id === c.mediaId)?.kind ?? '');
  const sel = s.project.clips.filter((c) => s.selection.includes(c.id) && pic(c)).map((c) => c.id);
  if (sel.length) return sel;
  const c = targetClip(pic);
  return c ? [c.id] : [];
}

export function mirror() {
  tally('mirror');
  const ids = pictureTargets();
  commit((p) => ({ ...p, clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, transform: { ...c.transform, flip: !c.transform.flip } } : c)) }));
}

/** CapCut Rotate: 90° clockwise (animated rotation turns with it). */
export function rotate90() {
  tally('rotate');
  const ids = pictureTargets();
  const turn = (v: number) => ((((v + 90 + 180) % 360) + 360) % 360) - 180;
  commit((p) => ({
    ...p,
    clips: p.clips.map((c) => {
      if (!ids.includes(c.id)) return c;
      const keys = c.keyframes?.rotation;
      return {
        ...c,
        transform: { ...c.transform, rotation: turn(c.transform.rotation) },
        keyframes: keys ? { ...c.keyframes, rotation: keys.map((k) => ({ ...k, v: k.v + 90 })) } : c.keyframes,
      };
    }),
  }));
}

/** CapCut V: switch clips off (not seen or heard) or back on. */
export function toggleClipsOn() {
  const s = getState();
  const ids = withLinked(s.project, s.selection, s.settings);
  if (!ids.length) return toast('Pehle clip select karo');
  const off = !s.project.clips.find((c) => c.id === ids[0])?.disabled;
  commit((p) => ({ ...p, clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, disabled: off || undefined } : c)) }));
  toast(off ? 'Clip off (dikhegi / sunegi nahi)' : 'Clip on');
}

export function splitAll() {
  tally('split');
  commit((p) => splitAt(p, getState().playhead, [], settings()).project);
}

/** CapCut [ and ]: select every clip left / right of the playhead. */
export function selectSide(side: 'left' | 'right') {
  const s = getState();
  const ids = s.project.clips.filter((c) => (side === 'left' ? c.start < s.playhead : clipEnd(c) > s.playhead)).map((c) => c.id);
  setState({ selection: ids, mediaSelection: [] });
}

function jumpMarker(dir: 1 | -1) {
  const s = getState();
  const eps = 0.5 / s.project.fps;
  const ts = s.project.markers.map((m) => m.time).sort((a, b) => a - b);
  const t = dir > 0 ? ts.find((x) => x > s.playhead + eps) : [...ts].reverse().find((x) => x < s.playhead - eps);
  if (t !== undefined) seek(t);
}

// Copy attributes / paste attributes (CapCut right-click): look, volume and animation, not timing.
let attrs: Pick<Clip, 'transform' | 'volume' | 'keyframes'> & { text?: Clip['text'] } | null = null;
export function copyAttributes(id: string) {
  const c = getState().project.clips.find((x) => x.id === id);
  if (!c) return;
  attrs = { transform: { ...c.transform }, volume: c.volume, keyframes: c.keyframes, text: c.text ? { ...c.text } : undefined };
  toast('Attributes copy hue');
}
export const hasAttributes = () => !!attrs;
export function pasteAttributes() {
  const a = attrs;
  const s = getState();
  if (!a || !s.selection.length) return;
  commit((p) => ({
    ...p,
    clips: p.clips.map((c) => {
      if (!s.selection.includes(c.id)) return c;
      const text = c.text && a.text ? { ...a.text, text: c.text.text } : c.text;
      return { ...c, transform: { ...a.transform }, volume: a.volume, keyframes: a.keyframes, text };
    }),
  }));
  toast(`${s.selection.length} clip pe attributes lage`);
}

/** Link the selected clips so they move together, or unlink them. */
export function setLinked(link: boolean) {
  const s = getState();
  const ids = link ? s.selection : withLinked(s.project, s.selection, { ...s.settings, linkage: true });
  if (link && ids.length < 2) return toast('Link ke liye 2 ya zyada clips select karo');
  const id = uid('lnk');
  commit((p) => ({ ...p, clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, linkId: link ? id : undefined } : c)) }));
}

// Phase 2: Auto Beats and Auto ducking.

const mediaOfClip = (c: Clip) => getState().project.media.find((m) => m.id === c.mediaId);
const hasSound = (c: Clip) => {
  const m = mediaOfClip(c);
  return !!m && (m.kind === 'audio' || (m.kind === 'video' && m.hasAudio));
};

/** The music the Auto Beats / ducking buttons act on: selected, else under the playhead, else the first. */
export function musicClip(): Clip | undefined {
  const s = getState();
  const audio = (c: Clip) => mediaOfClip(c)?.kind === 'audio';
  const under = (c: Clip) => s.playhead >= c.start && s.playhead < clipEnd(c);
  return (
    s.project.clips.find((c) => s.selection.includes(c.id) && hasSound(c)) ??
    s.project.clips.find((c) => audio(c) && under(c)) ??
    s.project.clips.find(audio)
  );
}

/** Auto Beats: mark the beat of the music; clips then snap to it. Press again to remove. */
export async function autoBeats(clipId?: string) {
  tally('autoBeats');
  const c = clipId ? getState().project.clips.find((x) => x.id === clipId) : musicClip();
  const m = c && mediaOfClip(c);
  if (!c || !m) return toast('Pehle music timeline pe daalo (ya select karo)');
  if (m.beats) {
    commit((p) => ({ ...p, media: p.media.map((x) => (x.id === m.id ? { ...x, beats: undefined } : x)) }));
    return toast('Beats hata diye');
  }
  if (!isDesktop || !m.path) return toast('Auto Beats desktop app mein chalta hai (browser preview mein nahi)');
  toast(`Beats dhundh raha hoon: ${m.name}…`);
  try {
    const beats = await detectBeats(m);
    commit((p) => ({ ...p, media: p.media.map((x) => (x.id === m.id ? { ...x, beats } : x)) }));
    toast(`${beats.times.length} beats mile · ${Math.round(beats.bpm)} BPM · ab clips beat pe chipakti hain (Snapping on ho to)`);
  } catch (e) {
    toast(`Beats nahi mile: ${String(e instanceof Error ? e.message : e)}`);
  }
}

/** Auto ducking: volume keyframes that lower this clip while other sound (speech) plays. */
export async function autoDuck(clipId: string, db = -12) {
  tally('autoDuck');
  const s = getState();
  const music = s.project.clips.find((c) => c.id === clipId);
  if (!music) return;
  const muted = (c: Clip) => s.project.tracks.find((t) => t.id === c.trackId)?.muted;
  const voices = s.project.clips.filter(
    (c) => c.id !== clipId && !c.disabled && c.freeze === undefined && c.volume > 0 && hasSound(c) && !muted(c) &&
      c.start < clipEnd(music) && clipEnd(c) > music.start,
  );
  if (!voices.length) return toast('Is music ke saath koi aur awaaz (V.O. ya video ki awaaz) nahi mili');
  toast('Awaaz dhundh raha hoon…');
  const sources: VoiceSource[] = [];
  for (const c of voices) {
    const m = mediaOfClip(c);
    const peaks = m && (await waveform(m));
    if (peaks) sources.push({ clip: c, peaks, perSec: PEAKS_PER_SEC });
  }
  const ranges = speechRanges(music.start, clipEnd(music), sources);
  if (!ranges.length) return toast('Music ke neeche koi bolne ki awaaz nahi mili');
  const keys = duckKeyframes(music, ranges, db);
  commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, keyframes: { ...c.keyframes, volume: keys } } : c)) }));
  toast(`Ducking laga: ${ranges.length} jagah music ${Math.abs(db)} dB dheema · timeline pe ◆ se badal sakte ho`);
}

export function removeDuck(clipId: string) {
  commit((p) => ({
    ...p,
    clips: p.clips.map((c) => {
      if (c.id !== clipId || !c.keyframes?.volume) return c;
      const { volume: _drop, ...rest } = c.keyframes;
      return { ...c, keyframes: Object.keys(rest).length ? rest : undefined };
    }),
  }));
}

// Auto Captions (Phase 2): Whisper on this computer → caption texts on a Captions track.

export function loadCaptionOptions(): CaptionOptions & { model: string } {
  try {
    return { ...DEFAULT_CAPTIONS, model: 'best', ...JSON.parse(localStorage.getItem('tfs.captions') ?? '{}') };
  } catch {
    return { ...DEFAULT_CAPTIONS, model: 'best' };
  }
}

export async function autoCaptions(o: CaptionOptions & { model: string }, onlySelected = false) {
  tally('autoCaptions');
  localStorage.setItem('tfs.captions', JSON.stringify(o));
  if (getState().captionJob) return;
  if (!isDesktop) return toast('Auto Captions desktop app mein chalta hai (browser preview mein nahi)');
  const s = getState();
  const clips = soundClips(s.project, onlySelected ? s.selection : undefined);
  if (!clips.length) return toast(onlySelected ? 'Selected clips mein awaaz nahi hai' : 'Timeline pe koi awaaz wali clip nahi hai');
  const whisper = CAPTION_LANGS.find((l) => l.id === o.lang)?.whisper ?? 'auto';
  const job = (stage: 'download' | 'listen' | 'build', pct: number, label: string) => setState({ captionJob: { stage, pct, label } });
  let current = '';
  const stop = await onCaptionsProgress((stage, pct) => {
    const j = getState().captionJob;
    if (j) setState({ captionJob: { ...j, stage, pct } });
  });
  try {
    const model = (await captionModels()).find((m) => m.id === o.model);
    if (model && !model.ready) {
      job('download', 0, `Model download (${model.size_mb} MB, sirf pehli baar)`);
      await downloadCaptionModel(o.model);
    }
    const words = new Map<string, Word[]>();
    const ranges = [...usedRanges(clips)];
    for (const [i, [mediaId, r]] of ranges.entries()) {
      const m = s.project.media.find((x) => x.id === mediaId);
      if (!m?.path) continue;
      current = m.name;
      job('listen', 0, `Sun raha hoon ${ranges.length > 1 ? `(${i + 1}/${ranges.length}) ` : ''}${m.name}`);
      words.set(mediaId, (await transcribe(m.path, whisper, o.model, r.from, r.to)).words);
    }
    job('build', 100, 'Captions bana raha hoon');
    // Clips may have moved while Whisper was listening: place words using the timeline as it is now.
    const now = soundClips(getState().project, onlySelected ? s.selection : undefined);
    const groups = groupWords(timelineWords(now, (id) => words.get(id)), o);
    if (!groups.length) return toast('Koi bolne ki awaaz samajh nahi aayi');
    commit((p) => applyCaptions(p, groups, o.style, o.anim ?? '', o.place, o.karaoke ? { mode: o.karaoke, color: o.karaokeColor ?? '#FFD25E' } : undefined));
    toast(`${groups.length} captions ban gaye · galti ho to Captions list mein seedha likh ke theek karo`);
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e);
    toast(msg === 'Cancel' ? 'Captions rok diye' : `Captions nahi bane${current ? ` (${current})` : ''}: ${msg}`);
  } finally {
    stop();
    setState({ captionJob: null });
  }
}

export function stopCaptions() {
  void cancelCaptions();
}

export function editCaption(id: string, text: string) {
  commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id && c.text ? { ...c, text: { ...c.text, text } } : c)) }));
}

export function captionsStyleToAll(fromId: string) {
  commit((p) => styleAllCaptions(p, fromId));
  toast('Saare captions pe ye style lag gaya');
}

export function deleteAllCaptions() {
  commit(removeCaptions);
}

export async function saveSrt() {
  const srt = toSrt(getState().project);
  if (!srt) return toast('Pehle captions banao');
  const name = `${getState().project.name}.srt`;
  if (await saveTextFile(name, srt)) toast('SRT file save hui (YouTube / client ke liye)');
}

export function removeSelected() {
  tally('delete');
  const s = getState();
  if (!s.selection.length) return;
  commit((p) => deleteClips(p, s.selection, settings()), { selection: [] });
}

export function trimSide(side: 'left' | 'right') {
  tally('trimSide');
  const s = getState();
  const under = (c: Clip) => s.playhead > c.start && s.playhead < clipEnd(c);
  // The selected clip if the playhead is on it, otherwise the main-track clip under the playhead.
  const id = s.project.clips.find((c) => s.selection.includes(c.id) && under(c))?.id ?? s.project.clips.find(
    (c) => s.project.tracks.find((t) => t.id === c.trackId)?.main && under(c),
  )?.id;
  if (!id) return;
  commit((p) => deleteSide(p, id, s.playhead, side, settings()));
  if (side === 'left') {
    const c = getState().project.clips.find((x) => x.id === id);
    if (c) seek(c.start);
  }
}

export function addMarker() {
  tally('marker');
  const s = getState();
  if (s.project.markers.some((m) => Math.abs(m.time - s.playhead) < FRAME)) return;
  commit((p) => ({
    ...p,
    markers: [...p.markers, { id: uid('mk'), time: s.playhead, color: '#4FA3FF', label: '' }].sort((a, b) => a.time - b.time),
  }));
}

export function removeMarker(id: string) {
  commit((p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) }));
}

export function detachAudio(id: string) {
  tally('detachAudio');
  commit((p) => separateAudio(p, id));
}

let clipboard: Clip[] = [];
export function copy() {
  const s = getState();
  clipboard = s.project.clips.filter((c) => s.selection.includes(c.id));
  if (clipboard.length) toast(`${clipboard.length} clip copy hui`);
}

export function paste() {
  tally('paste');
  if (!clipboard.length) return;
  const created: string[] = [];
  const first = Math.min(...clipboard.map((c) => c.start));
  for (const c of clipboard) {
    const m = getState().project.media.find((x) => x.id === c.mediaId);
    const at = getState().playhead + (c.start - first);
    commit((p) => {
      const r = m ? addMedia(p, m, at, settings(), c.trackId) : addText(p, at, c.text?.text);
      created.push(r.clipId);
      return {
        ...r.project,
        clips: r.project.clips.map((x) =>
          x.id === r.clipId ? { ...x, in: c.in, out: c.out, speed: c.speed, volume: c.volume, transform: { ...c.transform }, text: c.text ? { ...c.text } : undefined } : x,
        ),
      };
    });
  }
  setState({ selection: created });
}

export const newBlankProject = () => void newProjectHere();

/** Ctrl+S: save into the library, and to the project's .tfsproj file if it has one. */
export async function save() {
  const s = getState();
  try {
    if (s.filePath) await saveProjectFile(s.project, s.filePath);
    await persistProject(s.project);
    setState({ dirty: false, lastSaved: Date.now() });
    toast(s.filePath ? `Saved: ${s.filePath}` : 'Saved (Home pe milega)');
  } catch (e) {
    toast(`Save nahi hua: ${String(e)}`);
  }
}

/** Write the project to a .tfsproj file anywhere (to share or back up). */
export async function saveAs() {
  const s = getState();
  try {
    const path = await saveProjectFile(s.project, null);
    if (path) {
      await persistProject(s.project, path);
      setState({ filePath: path, dirty: false, lastSaved: Date.now() });
    }
    toast(path ? `Saved: ${path}` : 'Project file download ho gayi');
  } catch (e) {
    toast(`Save nahi hua: ${String(e)}`);
  }
}

export async function open() {
  try {
    const r = await openProjectFile();
    if (r) {
      await adoptProject(r.project, r.path);
      const missing = r.project.media.filter((m) => !m.url).length;
      toast(missing ? `${missing} media file nahi mili (offline). Desktop app mein Relink aayega.` : 'Project khul gaya');
    }
  } catch (e) {
    toast(`Project nahi khula: ${String(e)}`);
  }
}

export function run(action: Action) {
  const s = getState();
  const step = 1 / s.project.fps;
  switch (action) {
    case 'playPause': return togglePlay();
    case 'toolSelect': return setState({ tool: 'select' });
    case 'toolBlade': return setState({ tool: s.tool === 'blade' ? 'select' : 'blade' });
    case 'prevEdit': return jumpEdit(-1);
    case 'nextEdit': return jumpEdit(1);
    case 'zoomFit': return zoomFit();
    case 'cut': copy(); return removeSelected();
    case 'detachAudio': return detachSelected();
    case 'shortcuts': return setState({ shortcutsOpen: true, playing: false });
    case 'splitAll': return splitAll();
    case 'freeze': return freezeFrame();
    case 'mirror': return mirror();
    case 'rotate': return rotate90();
    case 'toggleClip': return toggleClipsOn();
    case 'selectLeft': return selectSide('left');
    case 'selectRight': return selectSide('right');
    case 'nextMarker': return jumpMarker(1);
    case 'prevMarker': return jumpMarker(-1);
    case 'toggleLinkage': return setState({ settings: { ...s.settings, linkage: !s.settings.linkage } });
    case 'toggleSkim': return setState({ settings: { ...s.settings, skimming: !s.settings.skimming }, skim: null });
    case 'autoBeats': return void autoBeats();
    case 'split': return split();
    case 'delete': return s.mediaSelection.length ? askDeleteMedia() : removeSelected();
    case 'deleteLeft': return trimSide('left');
    case 'deleteRight': return trimSide('right');
    case 'marker': return addMarker();
    case 'undo': return undo();
    case 'redo': return redo();
    case 'save': return void save();
    case 'export': return setState({ exportOpen: true, playing: false });
    case 'import': return void importMedia();
    case 'selectAll':
      if (s.mediaSelection.length) {
        const keys = [...childBins(s.project, s.mediaBin).map((b) => `b:${b}`), ...mediaIn(s.project, s.mediaBin).map((m) => `m:${m.id}`)];
        return setState({ mediaSelection: keys });
      }
      return setState({ selection: s.project.clips.map((c) => c.id) });
    case 'deselect': return setState(s.tool === 'blade' ? { tool: 'select' } : { selection: [], mediaSelection: [], mediaConfirm: null });
    case 'frameBack': return seek(s.playhead - step);
    case 'frameFwd': return seek(s.playhead + step);
    case 'secBack': return seek(s.playhead - 1);
    case 'secFwd': return seek(s.playhead + 1);
    case 'home': return seek(0);
    case 'end': return seek(projectDuration(s.project));
    case 'zoomIn': return setState({ zoom: Math.min(600, s.zoom * 1.25) });
    case 'zoomOut': return setState({ zoom: Math.max(4, s.zoom / 1.25) });
    case 'toggleSnap': return setState({ settings: { ...s.settings, snapping: !s.settings.snapping } });
    case 'toggleMagnet': return setState({ settings: { ...s.settings, magnet: !s.settings.magnet } });
    case 'addText': return addTextClip();
    case 'copy': return copy();
    case 'paste': return paste();
  }
}

/**
 * Guide Track: a reference video or a song (e.g. the Instagram audio) on its own track, to cut to.
 * It plays in the preview but never goes into the export. A video guide starts hidden (eye = compare).
 */
export async function importGuide() {
  let items: MediaItem[] = [];
  try {
    items = await pickMedia(undefined, kitFolder());
  } catch (e) {
    return toast(`Import nahi hua: ${String(e)}`);
  }
  const m = items.find((x) => x.kind !== 'image');
  if (!m) return items.length ? toast('Guide Track ke liye video ya audio file chahiye') : undefined;
  const media: MediaItem = { ...m, reference: true };
  const kind = m.kind === 'video' ? 'video' : 'audio';
  const track: Track = { id: uid('tr'), kind, name: m.kind === 'video' ? 'Reference' : 'Guide', guide: true, locked: false, hidden: m.kind === 'video', muted: false };
  commit((p) => {
    const tracks = kind === 'audio' ? [...p.tracks, track] : [track, ...p.tracks];
    const r = addMedia({ ...p, media: [...p.media, media], tracks }, media, 0, settings(), track.id);
    return r.project;
  });
  toast(m.kind === 'video' ? 'Reference video Guide Track pe: export mein nahi jayega (aankh dabao to upar dikhega)' : 'Guide Track laga: preview mein bajega, export mein mute');
}

/** Turn a track into a Guide Track (or back). */
export function toggleGuide(trackId: string) {
  commit((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, guide: !t.guide || undefined } : t)) }));
}

/** The beats (timeline times) of the music clip, or a message why there are none. */
function musicBeats(density: Density): { clip: Clip; times: number[] } | string {
  const c = musicClip();
  const m = c && mediaOfClip(c);
  if (!c || !m) return 'Pehle music timeline pe daalo (ya select karo)';
  if (!m.beats) return 'Pehle Beats dhundho (music pe Auto Beats)';
  const times = beatsOnTimeline(c, m.beats, density);
  return times.length ? { clip: c, times } : 'Is density pe koi beat nahi mili: "Every beat" try karo';
}

/** Auto cut to beat: every cut on the main track moves onto a beat. */
export function autoCutToBeat(density: Density) {
  tally('autoCutBeat');
  const r = musicBeats(density);
  if (typeof r === 'string') return toast(r);
  commit((p) => cutToBeats(p, r.times, settings()));
  toast('Main track ke saare cuts beat pe aa gaye (Ctrl+Z = wapas)');
}

/** Beat preset on the selected picture clips (or every main-track clip): a hit on each beat. */
export function beatPreset(preset: BeatPreset, density: Density) {
  tally('beatPreset');
  const r = musicBeats(density);
  if (typeof r === 'string') return toast(r);
  const s = getState();
  const isPicture = (c: Clip) => !!c.mediaId && mediaOfClip(c)?.kind !== 'audio' && !c.disabled;
  const sel = s.project.clips.filter((c) => s.selection.includes(c.id) && isPicture(c));
  const main = mainTrack(s.project);
  const targets = sel.length ? sel : s.project.clips.filter((c) => c.trackId === main.id && isPicture(c));
  if (!targets.length) return toast('Koi video clip nahi mili');
  const ids = new Set(targets.map((c) => c.id));
  commit((p) => ({ ...p, clips: p.clips.map((c) => (ids.has(c.id) ? punchClip(c, r.times, preset) : c)) }));
  toast(`${BEAT_PRESETS.find(([id]) => id === preset)![1]}: ${targets.length} clip${targets.length > 1 ? 's' : ''} pe har beat pe`);
}

/** Reference edit: find its cuts and cut the main track to the same shot lengths. */
export async function copyReferenceRhythm(mediaId: string) {
  tally('copyRhythm');
  const m = getState().project.media.find((x) => x.id === mediaId);
  if (!m?.path) return toast('Reference video ka file path nahi mila');
  try {
    const cuts = await sceneCuts(m.path);
    const shots = shotLengths(cuts, m.duration);
    if (shots.length < 2) return toast('Reference mein cuts nahi mile (ek hi lamba shot lagta hai)');
    commit((p) => copyRhythm(p, shots, settings()));
    const avg = shots.reduce((a, b) => a + b, 0) / shots.length;
    toast(`Reference: ${shots.length} shots, ~${avg.toFixed(1)}s each. Main track usi rhythm pe cut ho gaya (Ctrl+Z = wapas)`);
  } catch (e) {
    toast(String((e as Error).message ?? e));
  }
}
