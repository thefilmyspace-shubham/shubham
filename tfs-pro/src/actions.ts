// Editor commands shared by buttons, menus and keyboard shortcuts.
import { commit, getState, redo, setState, toast, undo } from './store';
import {
  addMedia, addText, clipEnd, deleteClips, deleteSide, FRAME, mainTrack, moveClip, projectDuration, separateAudio, splitAt,
} from './model/timeline';
import { Clip, MediaItem, Project, TransitionType, uid } from './model/types';
import { fmtShort } from './lib/time';
import { canTransition, DEFAULT_TRANSITION, maxTransition, previousClip, TRANSITIONS } from './model/transitions';
import { Action } from './lib/keymap';
import { fileUrl, ImportProgress, missingFiles, openProjectFile, pickFolder, pickMedia, pickReplacement, saveProjectFile } from './lib/platform';
import { resetMedia } from './lib/media';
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
      clips: q.clips.map((c) => (ids.includes(c.id) ? { ...c, transition: { type, duration: Math.min(c.transition?.duration ?? DEFAULT_TRANSITION, maxTransition(q, c)) } } : c)),
    }));
    return toast(`${name}: ${ids.length} cuts pe laga`);
  }
  const target = transitionTarget();
  if (!target) return toast('Pehle do clips timeline pe saath mein rakho, ya ek clip select karo');
  commit(
    (q) => ({
      ...q,
      clips: q.clips.map((c) => (c.id === target.id ? { ...c, transition: { type, duration: Math.min(c.transition?.duration ?? DEFAULT_TRANSITION, maxTransition(q, c)) } } : c)),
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
function copy() {
  const s = getState();
  clipboard = s.project.clips.filter((c) => s.selection.includes(c.id));
  if (clipboard.length) toast(`${clipboard.length} clip copy hui`);
}

function paste() {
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
