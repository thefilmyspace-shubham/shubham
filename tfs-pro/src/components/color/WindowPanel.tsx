// Power window (DaVinci style): a node's grade shows only inside a shape (circle for a face, a
// linear band for the sky…), with a soft edge. The window sits on the clip and moves with it.
import { setState } from '../../store';
import { ColorGrade, Mask, MaskShape } from '../../model/types';
import { defaultMask } from '../../lib/maskImage';
import { MaskControls } from '../MaskPanel';
import { editGrade } from './edit';
import { newNode, windowNode } from '../../model/color';

export function WindowPanel({ clipId, node, g, W, H }: { clipId: string; node: number; g: ColorGrade; W: number; H: number }) {
  const n = node >= 2 ? g.nodes?.[node - 2] : undefined;
  const setWindow = (fn: (w: Mask | undefined) => Mask | undefined, final: boolean) =>
    editGrade(clipId, (x) => ({ ...x, nodes: (x.nodes ?? []).map((k, i) => (i === node - 2 ? { ...k, window: fn(k.window) } : k)) }), final);
  if (!n) {
    return (
      <div className="cp-window">
        <p className="hint">Power window node 2 ya uske baad wale node pe lagta hai: Primary (node 1) poori picture pe rehta hai.</p>
        <button
          className="btn"
          onClick={() => {
            const k = (g.nodes ?? []).length + 2;
            editGrade(clipId, (x) => ({ ...x, nodes: [...(x.nodes ?? []), { ...newNode('Window'), window: { ...defaultMask('circle'), feather: 0.3 } }] }), true);
            setState({ colorNode: k });
          }}
        >
          + Window wala node banao
        </button>
      </div>
    );
  }
  const first = windowNode(g);
  const pick = (shape: MaskShape | null) =>
    setWindow((w) => (shape ? { ...defaultMask(shape), feather: 0.3, ...(w ? { x: w.x, y: w.y, feather: w.feather, invert: w.invert, rotation: w.rotation } : {}) } : undefined), true);
  return (
    <div className="cp-window">
      <MaskControls
        m={n.window}
        W={W}
        H={H}
        label="Window shape"
        invertText="Invert (window ke bahar grade, andar nahi)"
        onPick={pick}
        onSet={(patch, final) => setWindow((w) => (w ? { ...w, ...patch } : w), final)}
      />
      {first && first !== n && n.window && <p className="hint warn">Ek clip pe abhi ek hi power window chalti hai: node {(g.nodes ?? []).indexOf(first) + 2} wali lag rahi hai, ye wali nahi.</p>}
      <p className="hint" style={{ margin: 0 }}>Is node ke wheels / curves / sliders sirf window ke andar lagte hain. Window clip ke saath chalti hai; chehra track karke window ko follow karana abhi nahi.</p>
    </div>
  );
}
