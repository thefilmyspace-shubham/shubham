// Editing a clip's grade from the Color page: node 1 is the grade itself, node 2… are `nodes`.
import { getState, useStore } from '../../store';
import { NEUTRAL } from '../../model/color';
import { Clip, ColorGrade, Correction } from '../../model/types';
import { liveEdit } from '../Properties';

export const gradeOf = (c: Clip): ColorGrade => ({ ...NEUTRAL, ...c.color });

/** The corrections of node n (1 = first) in a grade. */
export function nodeOf(g: ColorGrade, n: number): Correction | undefined {
  return n <= 1 ? g : g.nodes?.[n - 2];
}

/** Change a clip's grade. The grade stays even when it is neutral (empty nodes are kept). */
export function editGrade(clipId: string, fn: (g: ColorGrade) => ColorGrade, final: boolean) {
  liveEdit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, color: fn(gradeOf(c)) } : c)) }), final);
}

/** Change node n's corrections. */
export function editNode(clipId: string, n: number, fn: (c: Correction) => Partial<Correction>, final: boolean) {
  editGrade(
    clipId,
    (g) => {
      if (n <= 1) return { ...g, ...fn(g) };
      const nodes = [...(g.nodes ?? [])];
      const at = n - 2;
      if (!nodes[at]) return g;
      nodes[at] = { ...nodes[at], ...fn(nodes[at]) };
      return { ...g, nodes };
    },
    final,
  );
}

/** The picture clip the Color page works on: the selected one, else the one under the playhead. */
export function useColorClip(): Clip | undefined {
  return useStore((s) => {
    const p = s.project;
    const pic = (c: Clip) => !c.text && p.media.find((m) => m.id === c.mediaId && m.kind !== 'audio');
    const sel = p.clips.find((c) => c.id === s.selection[0] && pic(c));
    return sel;
  });
}

export const nodeIndex = () => getState().colorNode;
