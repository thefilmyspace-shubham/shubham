import { commit } from '../store';
import { Clip, Mask, MaskShape, Project } from '../model/types';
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
      <p className="hint" style={{ margin: 0 }}>AI object mask (sirf insaan / cheez kaatna) abhi nahi: uske liye segmentation model chahiye, baad mein.</p>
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
