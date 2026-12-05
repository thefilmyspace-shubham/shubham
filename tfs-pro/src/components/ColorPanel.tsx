import { useState } from 'react';
import { commit, setState, toast, useStore } from '../store';
import { Clip, ColorGrade, Project } from '../model/types';
import { isGraded, keepGrade, LOOKS, NEUTRAL, Sliders } from '../model/color';
import { forgetLut, lutLibrary, pickLut, useLut } from '../lib/luts';
import { liveEdit, Slider } from './Properties';

type Key = keyof Sliders;
export const SLIDERS: { key: Key; label: string; min: number; max: number; scale: number; unit: string; step: number }[] = [
  { key: 'exposure', label: 'Exposure', min: -2, max: 2, scale: 1, unit: 'stop', step: 0.05 },
  { key: 'temperature', label: 'Temperature (garam / thanda)', min: -100, max: 100, scale: 100, unit: '', step: 1 },
  { key: 'tint', label: 'Tint (hara / gulabi)', min: -100, max: 100, scale: 100, unit: '', step: 1 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, scale: 100, unit: '', step: 1 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100, scale: 100, unit: '', step: 1 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100, scale: 100, unit: '', step: 1 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, scale: 100, unit: '', step: 1 },
  { key: 'vibrance', label: 'Vibrance (skin safe)', min: -100, max: 100, scale: 100, unit: '', step: 1 },
];

const withGrade = (p: Project, ids: string[], g: ColorGrade | undefined): Project => ({
  ...p,
  clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, color: keepGrade(g) ? g : undefined } : c)),
});

/** Color page for one picture clip: looks, sliders, LUT, before / after, copy to other clips. */
export function ColorPanel({ clip }: { clip: Clip }) {
  const project = useStore((s) => s.project);
  const bypass = useStore((s) => s.gradeBypass);
  const page = useStore((s) => s.page);
  const [lib, setLib] = useState(lutLibrary);
  const g: ColorGrade = { ...NEUTRAL, ...clip.color };
  const lutState = useLut(g.lut?.path);
  const kitLut = useStore((s) => s.library.clients.find((c) => c.id === s.library.projects.find((x) => x.id === s.project.id)?.clientId))?.kit.lut;
  const set = (patch: Partial<ColorGrade>, final: boolean) =>
    liveEdit((p) => {
      const c = p.clips.find((x) => x.id === clip.id)!;
      return withGrade(p, [c.id], { ...NEUTRAL, ...c.color, ...patch });
    }, final);
  const sameFile = project.clips.filter((c) => c.mediaId && c.mediaId === clip.mediaId && c.id !== clip.id);
  const pictures = project.clips.filter((c) => {
    const m = project.media.find((x) => x.id === c.mediaId);
    return m && m.kind !== 'audio' && c.id !== clip.id;
  });

  const addLut = async () => {
    try {
      const ref = await pickLut();
      if (!ref) return;
      setLib(lutLibrary());
      set({ lut: { ...ref, amount: 1 } }, true);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="color-panel">
      {page === 'edit' && (
        <button className="btn small primary" title="Wheels, curves, HSL qualifier, nodes, scopes, Color Match" onClick={() => setState({ page: 'color', gradeBypass: false })}>
          Poora Color page kholo
        </button>
      )}
      <div className="field">
        <span className="field-row">Look (shuruaat)</span>
        <div className="anim-grid" role="group" aria-label="Looks">
          {LOOKS.map((l) => (
            <button key={l.id} onClick={() => set({ ...NEUTRAL, ...l.g, lut: g.lut }, true)}>{l.name}</button>
          ))}
        </div>
      </div>

      <div className="field card-box">
        <div className="field-row"><b>LUT</b>{g.lut && <button className="btn small" onClick={() => set({ lut: undefined }, true)}>Hatao</button>}</div>
        <select
          aria-label="LUT"
          value={g.lut?.path ?? ''}
          onChange={(e) => {
            const ref = lib.find((x) => x.path === e.target.value);
            set({ lut: ref ? { ...ref, amount: g.lut?.amount ?? 1 } : undefined }, true);
          }}
        >
          <option value="">Koi LUT nahi</option>
          {lib.map((l) => <option key={l.path} value={l.path}>{l.name}</option>)}
          {g.lut && !lib.some((l) => l.path === g.lut!.path) && <option value={g.lut.path}>{g.lut.name}</option>}
        </select>
        <div className="inline">
          {kitLut && g.lut?.path !== kitLut.path && (
            <button className="btn small primary" title="Client Kit ka LUT" onClick={() => set({ lut: { ...kitLut, amount: 1 } }, true)}>Client LUT: {kitLut.name}</button>
          )}
          <button className="btn small" onClick={() => void addLut()}>+ .cube LUT add karo</button>
          {g.lut && lib.some((l) => l.path === g.lut!.path) && (
            <button className="btn small" title="List se hatao (file delete nahi hogi)" onClick={() => { forgetLut(g.lut!.path); setLib(lutLibrary()); }}>List se hatao</button>
          )}
        </div>
        {lutState.error && <p className="hint warn-text" style={{ margin: 0 }}>{lutState.error}</p>}
        {g.lut && (
          <Slider label="LUT kitna" unit="%" value={g.lut.amount * 100} min={0} max={100} step={1} reset={100}
            onChange={(v, f) => set({ lut: { ...g.lut!, amount: v / 100 } }, f)} />
        )}
        <p className="hint" style={{ margin: 0 }}>
          DJI D-Log M footage: DJI ki official "D-Log M to Rec.709" .cube ek baar add karo, list mein yaad rahegi. Exposure aur temperature LUT se pehle lagte hain (jaise camera pe).
        </p>
      </div>

      {SLIDERS.map((s) => (
        <Slider key={s.key} label={s.label} unit={s.unit} value={g[s.key] * s.scale} min={s.min} max={s.max} step={s.step} reset={0}
          onChange={(v, f) => set({ [s.key]: v / s.scale } as Partial<ColorGrade>, f)} />
      ))}

      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <button className={`btn small${bypass ? ' on' : ''}`} aria-pressed={bypass} onClick={() => setState({ gradeBypass: !bypass })}>
          {bypass ? 'Before (bina color)' : 'Before / After'}
        </button>
        <button className="btn small" disabled={!isGraded(clip.color)} onClick={() => commit((p) => withGrade(p, [clip.id], undefined))}>Reset</button>
      </div>
      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <button className="btn small" disabled={!sameFile.length} onClick={() => {
          commit((p) => withGrade(p, sameFile.map((c) => c.id), clip.color));
          toast(`Same file ke ${sameFile.length} clips pe laga`);
        }}>Same file wale clips pe ({sameFile.length})</button>
        <button className="btn small" disabled={!pictures.length} onClick={() => {
          commit((p) => withGrade(p, pictures.map((c) => c.id), clip.color));
          toast(`${pictures.length} clips pe ye color laga`);
        }}>Saare clips pe ({pictures.length})</button>
      </div>
      <p className="hint" style={{ margin: 0 }}>Slider pe double click = 0. Preview aur export mein bilkul same rang (dono ek hi LUT se banate hain).</p>
    </div>
  );
}
