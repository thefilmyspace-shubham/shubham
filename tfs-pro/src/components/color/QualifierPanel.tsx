import { useEffect } from 'react';
import { setState, toast, useStore } from '../../store';
import { compileGrade, hueColor, qualifierFor } from '../../model/color';
import { ColorGrade, Correction, Qualifier } from '../../model/types';
import { useLut } from '../../lib/luts';
import { Slider } from '../Properties';
import { editNode } from './edit';

/** Ready-made selections for the usual jobs. */
const PRESETS: [string, Omit<Qualifier, 'hueShift' | 'satAdj' | 'expAdj'>][] = [
  ['Skin', { hue: 0.1, width: 0.05, sat: [0.1, 0.7], lum: [0.15, 0.95], soft: 0.06 }],
  ['Sky (neela)', { hue: 0.62, width: 0.08, sat: [0.12, 1], lum: [0.3, 1], soft: 0.08 }],
  ['Hariyali', { hue: 0.33, width: 0.1, sat: [0.12, 1], lum: [0.05, 0.9], soft: 0.08 }],
  ['Orange / diye', { hue: 0.13, width: 0.06, sat: [0.3, 1], lum: [0.2, 1], soft: 0.06 }],
];

const hueBar = Array.from({ length: 13 }, (_, i) => `rgb(${hueColor(i / 12, 0.3, 0.5).map((v) => Math.round(v * 255)).join(',')}) ${(i / 12) * 100}%`).join(', ');
const swatch = (h: number) => `rgb(${hueColor(h, 0.3, 0.5).map((v) => Math.round(v * 255)).join(',')})`;

/** HSL Qualifier: pick a colour, change only that (e.g. orange diyas, skin, sky). */
export function QualifierPanel({ clipId, node, c, grade }: { clipId: string; node: number; c: Correction; grade: ColorGrade }) {
  const pick = useStore((s) => s.colorPick);
  const view = useStore((s) => s.qualView);
  const user = useLut(grade.lut?.path).lut;
  const q = c.qual;
  const set = (patch: Partial<Qualifier>, final: boolean) =>
    editNode(clipId, node, (x) => ({ qual: { ...(x.qual ?? qualifierFor(0.9, 0.5, 0.2)), ...patch } }), final);

  // The preview sends the picked colour; the qualifier sees it after everything before it in the node.
  useEffect(() => {
    if (!pick) return;
    const on = (e: Event) => {
      const { clip, rgb } = (e as CustomEvent<{ clip: string; rgb: [number, number, number] }>).detail;
      if (clip !== clipId) return toast('Ye clip select nahi hai: pehle isi clip pe click karke select karo');
      const seen = compileGrade(grade, user, { until: node })(...rgb);
      editNode(clipId, node, (x) => ({ qual: qualifierFor(...seen, x.qual) }), true);
      setState({ colorPick: false, qualView: true });
      toast('Rang chun liya: ab neeche Saturation / Hue / Exposure se sirf wahi badlega');
    };
    window.addEventListener('tfs-color-pick', on);
    return () => window.removeEventListener('tfs-color-pick', on);
  }, [pick, clipId, node, grade, user]);

  useEffect(() => () => setState({ colorPick: false }), []);

  return (
    <div className="qual-panel">
      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <button className={`btn small${pick ? ' on' : ''}`} aria-pressed={pick} onClick={() => setState({ colorPick: !pick })}>
          {pick ? 'Preview pe rang pe click karo…' : 'Picker'}
        </button>
        <button className={`btn small${view ? ' on' : ''}`} aria-pressed={view} disabled={!q} title="Chuna hua hissa rang mein, baaki grey" onClick={() => setState({ qualView: !view })}>Highlight</button>
        {q && <label className="check"><input type="checkbox" checked={!!q.invert} onChange={(e) => set({ invert: e.target.checked }, true)} /> Ulta (baaki sab)</label>}
        {q && <button className="btn small" onClick={() => { editNode(clipId, node, () => ({ qual: undefined }), true); setState({ qualView: false }); }}>Hatao</button>}
      </div>
      {!q ? (
        <>
          <p className="hint">Picker se color chuno, sirf wahi badlega. Ya ek tayyar selection:</p>
          <div className="inline" style={{ flexWrap: 'wrap' }}>
            {PRESETS.map(([name, p]) => (
              <button key={name} className="btn small" onClick={() => { set({ ...p, invert: false, hueShift: 0, satAdj: 0, expAdj: 0 }, true); setState({ qualView: true }); }}>
                <span className="hue-swatch" style={{ background: swatch(p.hue) }} /> {name}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="qual-grid">
          <div>
            <div className="field-row"><b>Selection</b><span className="hue-swatch big" style={{ background: swatch(q.hue) }} /></div>
            <div className="hue-bar" style={{ background: `linear-gradient(90deg, ${hueBar})` }}>
              <span className="hue-range" style={{ left: `${(q.hue - q.width) * 100}%`, width: `${q.width * 200}%` }} />
              {q.hue - q.width < 0 && <span className="hue-range" style={{ left: `${(1 + q.hue - q.width) * 100}%`, width: `${(q.width - q.hue) * 100}%` }} />}
              {q.hue + q.width > 1 && <span className="hue-range" style={{ left: 0, width: `${(q.hue + q.width - 1) * 100}%` }} />}
            </div>
            <Slider label="Hue (rang)" unit="°" value={Math.round(q.hue * 360)} min={0} max={359} step={1} reset={36} onChange={(v, f) => set({ hue: v / 360 }, f)} />
            <Slider label="Hue width" unit="°" value={Math.round(q.width * 360)} min={2} max={180} step={1} reset={22} onChange={(v, f) => set({ width: v / 360 }, f)} />
            <Slider label="Saturation se" unit="%" value={Math.round(q.sat[0] * 100)} min={0} max={100} step={1} reset={10} onChange={(v, f) => set({ sat: [v / 100, q.sat[1]] }, f)} />
            <Slider label="Saturation tak" unit="%" value={Math.round(q.sat[1] * 100)} min={0} max={100} step={1} reset={100} onChange={(v, f) => set({ sat: [q.sat[0], v / 100] }, f)} />
            <Slider label="Luma se" unit="%" value={Math.round(q.lum[0] * 100)} min={0} max={100} step={1} reset={0} onChange={(v, f) => set({ lum: [v / 100, q.lum[1]] }, f)} />
            <Slider label="Luma tak" unit="%" value={Math.round(q.lum[1] * 100)} min={0} max={100} step={1} reset={100} onChange={(v, f) => set({ lum: [q.lum[0], v / 100] }, f)} />
            <Slider label="Soft edge" unit="%" value={Math.round(q.soft * 100)} min={0} max={30} step={1} reset={6} onChange={(v, f) => set({ soft: v / 100 }, f)} />
          </div>
          <div>
            <b>Sirf chune hue rang pe</b>
            <Slider label="Hue shift" unit="°" value={Math.round(q.hueShift * 360)} min={-180} max={180} step={1} reset={0} onChange={(v, f) => set({ hueShift: v / 360 }, f)} />
            <Slider label="Saturation" unit="" value={Math.round(q.satAdj * 100)} min={-100} max={100} step={1} reset={0} onChange={(v, f) => set({ satAdj: v / 100 }, f)} />
            <Slider label="Exposure" unit="stop" value={q.expAdj} min={-2} max={2} step={0.05} reset={0} onChange={(v, f) => set({ expAdj: v }, f)} />
            <p className="hint dim">Highlight on karke dekho kya chuna gaya hai. Kinare kharab lagein to Soft edge badhao.</p>
          </div>
        </div>
      )}
    </div>
  );
}
