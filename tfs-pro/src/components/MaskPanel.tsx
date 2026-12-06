import { useEffect, useState, useSyncExternalStore } from 'react';
import { commit, getState, toast, useStore } from '../store';
import { Clip, Cutout, Mask, MaskShape, Project } from '../model/types';
import { cutoutJob, makeCutout, subscribeCutouts } from '../lib/segment';
import { cutoutStale, personLayer } from '../model/cutout';
import { previewUrl } from '../lib/media';
import { srcAt } from '../model/speedcurve';
import { clipEnd } from '../model/timeline';
import { defaultMask, MASK_SHAPES } from '../lib/maskImage';
import { liveEdit, Slider } from './Properties';

const withMask = (p: Project, id: string, mask: Mask | undefined): Project => ({
  ...p,
  clips: p.clips.map((c) => (c.id === id ? { ...c, mask } : c)),
});

/** CapCut-style Mask tab: shape, position, size, turn, soft edge, invert. Moves with the clip. */
export function MaskPanel({ clip, W, H }: { clip: Clip; W: number; H: number }) {
  const m = clip.mask;
  const set = (patch: Partial<Mask>, final: boolean) =>
    liveEdit((p) => {
      const c = p.clips.find((x) => x.id === clip.id)!;
      return c.mask ? withMask(p, c.id, { ...c.mask, ...patch }) : p;
    }, final);
  const pick = (shape: MaskShape | null) =>
    commit((p) => withMask(p, clip.id, shape ? { ...defaultMask(shape), ...(m ? { x: m.x, y: m.y, feather: m.feather, invert: m.invert, rotation: m.rotation } : {}) } : undefined));
  return (
    <div className="mask-panel">
      <MaskControls m={m} W={W} H={H} onPick={pick} onSet={set} label="Mask shape" />
      {m && <p className="hint" style={{ margin: 0 }}>Mask clip ke saath chalta hai (scale, position, rotation, keyframes). Neeche wali track peeche dikhegi. Preview aur export same shape.</p>}
      <hr />
      <CutoutControls clip={clip} />
    </div>
  );
}

/** AI person cutout (CapCut Auto cutout): made once per clip, then preview and export use the same frames. */
function CutoutControls({ clip }: { clip: Clip }) {
  const job = useSyncExternalStore(subscribeCutouts, cutoutJob);
  const m = useStore((s) => s.project.media.find((x) => x.id === clip.mediaId));
  const cache = useStore((s) => (m ? s.mediaCache[m.id] : undefined));
  const fps = useStore((s) => Math.min(30, s.project.fps || 30));
  if (!m || m.kind === 'audio') return null;
  const cut = clip.cutout;
  const mine = job?.clipId === clip.id;
  const [picking, setPicking] = useState(false);
  // Object cutout: the next click on this clip in the preview chooses the object.
  useEffect(() => {
    if (!picking) return;
    document.body.classList.add('picking');
    const onClick = (e: MouseEvent) => {
      const layer = document.querySelector<HTMLElement>(`.preview .layer[data-clip="${clip.id}"]`);
      const r = layer?.getBoundingClientRect();
      if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      e.preventDefault();
      e.stopPropagation();
      setPicking(false);
      const c = getState().project.clips.find((x) => x.id === clip.id) ?? clip;
      let x = (e.clientX - r.left) / r.width;
      if (c.transform.flip) x = 1 - x;
      const T = Math.min(Math.max(getState().playhead, c.start), clipEnd(c) - 1e-3);
      void run({ x, y: (e.clientY - r.top) / r.height, at: m?.kind === 'image' ? 0 : srcAt(c, T) });
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPicking(false);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.body.classList.remove('picking');
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [picking]);
  const setCut = (cutout: Clip['cutout']) => commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clip.id ? { ...c, cutout } : c)) }));
  const run = async (object?: Cutout['object']) => {
    try {
      const c = getState().project.clips.find((x) => x.id === clip.id) ?? clip;
      const made = await makeCutout(c, m, previewUrl(m, cache), fps, object);
      if (getState().project.clips.some((x) => x.id === clip.id)) {
        setCut({ ...made, invert: cut?.invert });
        const what = object ? 'Object cutout ready' : 'Person cutout ready';
        toast(made.count > 1 ? `${what} (${made.count} frames)` : what);
      }
    } catch (e) {
      toast(String((e as Error).message ?? e));
    }
  };
  const isImage = m.kind === 'image';
  return (
    <div className="field">
      <b>AI cutout</b>
      {mine && job ? (
        <>
          <progress max={job.total} value={job.done} style={{ width: '100%' }} aria-label="Cutout progress" />
          <div className="inline">
            <span className="dim">{job.done} / {job.total} frames</span>
            <button className="btn small" onClick={job.cancel}>Cancel</button>
          </div>
        </>
      ) : !cut ? (
        <>
          <button className="btn" disabled={!!job} onClick={() => void run()}>AI se person kaato</button>
          {picking ? (
            <p className="hint warn-text" style={{ margin: 0 }}>Preview mein us cheez pe click karo jo kaatni hai… (Esc = ruko)</p>
          ) : (
            <button className="btn" disabled={!!job} onClick={() => setPicking(true)}>Koi bhi cheez kaato (click karo)</button>
          )}
          <p className="hint" style={{ margin: 0 }}>
            Person: har frame mein insaan dhundh ke baaki hata deta hai. Cheez (product, bottle, car…): playhead us frame pe rakho jahan wo saaf dikhe, phir preview mein us pe click karo; video mein wo cheez aage-peeche follow hoti hai. Models app ke andar hain, internet nahi chahiye.
            {!isImage && ` Video: ${fps} frames/sec, lambi clip mein time lagta hai.`}
          </p>
        </>
      ) : (
        <>
          <label className="inline"><input type="checkbox" checked={!!cut.invert} onChange={(e) => setCut({ ...cut, invert: e.target.checked })} /> {cut.object ? 'Invert (cheez hatao, background rakho)' : 'Invert (person hatao, background rakho)'}</label>
          {cutoutStale(clip, isImage) && <p className="hint warn-text" style={{ margin: 0 }}>Clip lambi ho gayi: naye hisse ka cutout nahi bana. Dobara banao.</p>}
          <div className="inline">
            <button className="btn small" disabled={!!job} onClick={() => void run(cut.object)}>Dobara banao</button>
            <button className="btn small" onClick={() => setCut(undefined)}>Cutout hatao</button>
          </div>
          <button className="btn" onClick={() => { commit((p) => personLayer(p, clip.id)); toast('Person sabse upar wali track pe: text ab person ke peeche dikhega'); }}>
            {cut.object ? 'Cheez alag layer pe (text peeche)' : 'Person alag layer pe (text peeche)'}
          </button>
          {isImage && (
            <button className="btn" onClick={() => { commit((p) => personLayer(p, clip.id, true)); toast('2.5D zoom: background dheere, person tez'); }}>
              2.5D zoom (photo)
            </button>
          )}
          <p className="hint" style={{ margin: 0 }}>Preview aur export same mask frames. Edge thoda soft hai; baal aur haath ke kinare perfect nahi honge. Cheez tez chale ya chhup jaaye to follow chhoot sakta hai: tab us frame se dobara click karo.</p>
        </>
      )}
    </div>
  );
}

/** Shape buttons and sliders of a mask (clip Mask tab, Color page power window). */
export function MaskControls({ m, W, H, onPick, onSet, label, invertText = 'Invert (andar chhupao, bahar dikhao)' }: {
  m: Mask | undefined; W: number; H: number; label: string; invertText?: string;
  onPick: (shape: MaskShape | null) => void;
  onSet: (patch: Partial<Mask>, final: boolean) => void;
}) {
  const set = onSet;
  const band = m?.shape === 'linear' || m?.shape === 'mirror';
  return (
    <>
      <div className="anim-grid" role="group" aria-label={label}>
        <button aria-pressed={!m} onClick={() => onPick(null)}>Koi nahi</button>
        {MASK_SHAPES.map((s) => (
          <button key={s.id} aria-pressed={m?.shape === s.id} onClick={() => onPick(s.id)}>{s.name}</button>
        ))}
      </div>
      {m && (
        <>
          <Slider label="Position X" unit="px" value={m.x * W} min={-W} max={W} step={1} reset={0} onChange={(v, f) => set({ x: v / W }, f)} />
          <Slider label="Position Y" unit="px" value={-m.y * H} min={-H} max={H} step={1} reset={0} onChange={(v, f) => set({ y: -v / H }, f)} />
          {!band && <Slider label="Width" unit="%" value={m.w * 100} min={1} max={200} step={1} reset={60} onChange={(v, f) => set({ w: v / 100 }, f)} />}
          {m.shape !== 'linear' && (
            <Slider label={m.shape === 'mirror' ? 'Patti ki motai' : 'Height'} unit="%" value={m.h * 100} min={1} max={200} step={1} reset={m.shape === 'mirror' ? 30 : 34} onChange={(v, f) => set({ h: v / 100 }, f)} />
          )}
          <Slider label="Rotation" unit="°" value={m.rotation} min={-180} max={180} step={1} reset={0} onChange={(v, f) => set({ rotation: v }, f)} />
          <Slider label="Feather (soft edge)" unit="%" value={m.feather * 100} min={0} max={100} step={1} reset={0} onChange={(v, f) => set({ feather: v / 100 }, f)} />
          {m.shape === 'rect' && <Slider label="Round corners" unit="%" value={m.round * 100} min={0} max={100} step={1} reset={0} onChange={(v, f) => set({ round: v / 100 }, f)} />}
          <label className="inline"><input type="checkbox" checked={m.invert} onChange={(e) => set({ invert: e.target.checked }, true)} /> {invertText}</label>
        </>
      )}
    </>
  );
}
