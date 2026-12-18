import { useState } from 'react';
import { commit, getState, isVerticalLayout, setState, toast, useStore } from '../../store';
import { autoBalance, bakeGrade, compileGrade, correctionOn, cubeText, isGraded, NEUTRAL, newNode, statsOf } from '../../model/color';
import { Clip, ColorGrade, ColorStats, Correction, Project } from '../../model/types';
import { clipEnd } from '../../model/timeline';
import { loadLut, useLut } from '../../lib/luts';
import { framePixels, pickReferenceImage } from '../../lib/frames';
import { previewUrl } from '../../lib/media';
import { saveTextFile } from '../../lib/platform';
import { seek } from '../../actions';
import { Preview } from '../Preview';
import { ColorPanel, SLIDERS } from '../ColorPanel';
import { Slider } from '../Properties';
import { editGrade, editNode, gradeOf, nodeOf, useColorClip } from './edit';
import { WheelsPanel } from './Wheels';
import { CurvesPanel } from './CurvesPanel';
import { QualifierPanel } from './QualifierPanel';
import { Scopes } from './Scopes';
import { WindowPanel } from './WindowPanel';
import { ASPECT_SIZE } from '../../model/types';
import { Resizer } from '../Resizer';

type Tool = 'wheels' | 'curves' | 'hsl' | 'window' | 'primary';
const TOOLS: [Tool, string][] = [['wheels', 'Wheels'], ['curves', 'Curves'], ['hsl', 'HSL Qualifier'], ['window', 'Power window'], ['primary', 'Primaries · LUT']];

/** What a node holds, in a few words. */
function nodeMeta(c: Correction, g?: ColorGrade): string {
  const parts: string[] = [];
  if (g?.lut) parts.push(`LUT ${g.lut.name}`);
  if (g?.match) parts.push(`Match ${Math.round(g.match.strength * 100)}%`);
  if (correctionOn({ ...NEUTRAL, exposure: c.exposure, temperature: c.temperature, tint: c.tint, contrast: c.contrast, highlights: c.highlights, shadows: c.shadows, saturation: c.saturation, vibrance: c.vibrance })) parts.push('Primaries');
  if (correctionOn({ ...NEUTRAL, wheels: c.wheels })) parts.push('Wheels');
  if (correctionOn({ ...NEUTRAL, curves: c.curves })) parts.push('Curves');
  if (c.qual) parts.push('Qualifier');
  if ((c as { window?: unknown }).window) parts.push('Window');
  return parts.join(' · ') || 'Khaali';
}

function NodeList({ clip }: { clip: Clip }) {
  const node = useStore((s) => s.colorNode);
  const g = gradeOf(clip);
  const nodes = g.nodes ?? [];
  const pick = (n: number) => setState({ colorNode: n, colorPick: false, qualView: false });
  const setNodes = (fn: (n: typeof nodes) => typeof nodes) => editGrade(clip.id, (x) => ({ ...x, nodes: fn(x.nodes ?? []) }), true);
  return (
    <div className="node-list">
      <div className="panel-head"><h2>Nodes</h2></div>
      <button className={`node${node === 1 ? ' on' : ''}`} onClick={() => pick(1)}>
        <span className="node-num">01</span>
        <span className="node-body"><b>Primary</b><small>{nodeMeta(g, g)}</small></span>
      </button>
      {nodes.map((n, i) => (
        <div key={n.id} className={`node${node === i + 2 ? ' on' : ''}${n.off ? ' off' : ''}${n.parallel && i > 0 ? ' parallel' : ''}`} role="button" tabIndex={0} onClick={() => pick(i + 2)}>
          <span className="node-num">{String(i + 2).padStart(2, '0')}</span>
          <span className="node-body">
            <b onDoubleClick={() => {
              const name = prompt('Node ka naam', n.name)?.trim();
              if (name) setNodes((l) => l.map((x) => (x.id === n.id ? { ...x, name } : x)));
            }}>{n.name}</b>
            <small>{n.off ? 'Band' : nodeMeta(n)}</small>
          </span>
          <span className="node-tools" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" aria-label={`${n.name} on`} title="On / off" checked={!n.off} onChange={() => setNodes((l) => l.map((x) => (x.id === n.id ? { ...x, off: !x.off } : x)))} />
            <button className={`link${n.parallel ? ' on' : ''}`} title="Parallel: upar wale node ke saath same picture se, dono ka average (DaVinci parallel node)" aria-pressed={!!n.parallel} disabled={i === 0} onClick={() => setNodes((l) => l.map((x) => (x.id === n.id ? { ...x, parallel: !x.parallel } : x)))}>∥</button>
            <button className="link" title="Upar" disabled={i === 0} onClick={() => { setNodes((l) => { const c = [...l]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c; }); pick(i + 1); }}>↑</button>
            <button className="link" title="Hatao" onClick={() => { setNodes((l) => l.filter((x) => x.id !== n.id)); pick(1); }}>×</button>
          </span>
        </div>
      ))}
      <button className="btn small" onClick={() => {
        setNodes((l) => [...l, newNode(`Node ${l.length + 2}`)]);
        pick(nodes.length + 2);
      }}>+ Add node</button>
      <p className="hint dim">Nodes upar se neeche ek ke baad ek lagte hain. ∥ = parallel (upar wale ke saath same picture, dono ka average). Naam pe double click = rename.</p>
      <div className="inline" style={{ flexWrap: 'wrap', marginTop: 'auto' }}>
        <button className="btn small" disabled={!clip.color} onClick={() => { commit((p) => withColor(p, [clip.id], undefined)); pick(1); }}>Grade reset</button>
        <CopyGrade clip={clip} />
      </div>
    </div>
  );
}

const withColor = (p: Project, ids: string[], g: ColorGrade | undefined): Project => ({
  ...p,
  clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, color: g } : c)),
});

function CopyGrade({ clip }: { clip: Clip }) {
  const project = useStore((s) => s.project);
  const pics = project.clips.filter((c) => c.id !== clip.id && !c.text && project.media.some((m) => m.id === c.mediaId && m.kind !== 'audio'));
  return (
    <button className="btn small" disabled={!pics.length || !clip.color} title="Ye poora grade (saare nodes) baaki picture clips pe" onClick={() => {
      commit((p) => withColor(p, pics.map((c) => c.id), clip.color));
      toast(`${pics.length} clips pe ye grade laga`);
    }}>Sab clips pe ({pics.length})</button>
  );
}

/** Picture clips in timeline order, like DaVinci's clip strip. */
function ClipStrip({ current }: { current?: Clip }) {
  const project = useStore((s) => s.project);
  const cache = useStore((s) => s.mediaCache);
  const clips = project.clips
    .filter((c) => !c.text && project.media.some((m) => m.id === c.mediaId && m.kind !== 'audio'))
    .sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  return (
    <div className="clip-strip" role="list" aria-label="Clips">
      {clips.map((c, i) => {
        const m = project.media.find((x) => x.id === c.mediaId)!;
        const thumb = m.thumb ?? cache[m.id]?.thumb;
        return (
          <button key={c.id} role="listitem" className={`strip-clip${current?.id === c.id ? ' on' : ''}`} title={m.name}
            onClick={() => {
              setState({ selection: [c.id], colorPick: false });
              const t = getState().playhead;
              if (t < c.start || t >= clipEnd(c)) seek(c.start + Math.min(0.5, (clipEnd(c) - c.start) / 2));
            }}>
            <span className="strip-thumb" style={{ backgroundImage: thumb ? `url(${thumb})` : undefined }} />
            <span className="strip-label">{String(i + 1).padStart(2, '0')}{isGraded(c.color) && <i className="graded-dot" title="Graded" />}</span>
          </button>
        );
      })}
      {!clips.length && <span className="hint">Timeline pe koi video / photo nahi.</span>}
    </div>
  );
}

let lastRef: { name: string; stats: ColorStats; thumb?: string } | null = null;

/** Color Match: a reference picture (or another clip), strength, skin protection, auto WB first. */
function MatchPanel({ clip }: { clip: Clip }) {
  const project = useStore((s) => s.project);
  const g = gradeOf(clip);
  const user = useLut(g.lut?.path).lut;
  const [ref, setRef] = useState(lastRef);
  const [strength, setStrength] = useState(g.match ? Math.round(g.match.strength * 100) : 80);
  const [skin, setSkin] = useState(g.match?.skin ?? true);
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState('');
  const others = project.clips.filter((c) => c.id !== clip.id && !c.text && project.media.some((m) => m.id === c.mediaId && m.kind !== 'audio'));

  const chooseRef = (r: typeof lastRef) => {
    lastRef = r;
    setRef(r);
  };

  /** Pixels from 3 moments of a clip (its media as shot). */
  const clipPixels = async (c: Clip) => {
    const m = project.media.find((x) => x.id === c.mediaId)!;
    const url = previewUrl(m, getState().mediaCache[m.id]);
    const span = c.out - c.in;
    return framePixels(url, m.kind === 'image' ? 'image' : 'video', [0.2, 0.5, 0.8].map((k) => c.in + span * k));
  };

  /** Stats of a clip as it looks after its own grade (to use another clip as the reference). */
  const fromClip = async (id: string) => {
    const c = project.clips.find((x) => x.id === id);
    if (!c) return;
    setBusy('Reference clip padh raha hoon…');
    try {
      const px = await clipPixels(c);
      const cg = c.color;
      const ul = cg?.lut ? await loadLut(cg.lut.path).catch(() => undefined) : undefined;
      const f = cg && isGraded(cg) ? compileGrade(cg, ul) : undefined;
      const m = project.media.find((x) => x.id === c.mediaId)!;
      chooseRef({ name: `Clip: ${m.name}`, stats: statsOf(px, f, 2) });
    } catch (e) {
      toast(`Clip padh nahi paaye: ${(e as Error).message ?? e}`);
    } finally {
      setBusy('');
    }
  };

  /** Match one clip: optional auto exposure / WB into node 1, then the transfer. */
  const matchClip = async (c: Clip, r: NonNullable<typeof lastRef>) => {
    const px = await clipPixels(c);
    const before = gradeOf(c);
    const bal = auto ? autoBalance(px, 2) : {};
    const base: ColorGrade = { ...before, ...bal, match: undefined };
    const ul = base.lut ? await loadLut(base.lut.path).catch(() => undefined) : undefined;
    // What the transfer sees: the clip after exposure, white balance and the LUT.
    const pre = compileGrade({ ...NEUTRAL, exposure: base.exposure, temperature: base.temperature, tint: base.tint, lut: base.lut }, ul);
    const from = statsOf(px, pre, 2);
    return { ...base, match: { ref: r.name, from, to: r.stats, strength: strength / 100, skin } } as ColorGrade;
  };

  const run = async (all: boolean) => {
    if (!ref) return;
    const targets = all ? [clip, ...others] : [clip];
    setBusy(`Match ho raha hai… 0/${targets.length}`);
    try {
      const out: Record<string, ColorGrade> = {};
      for (const [i, c] of targets.entries()) {
        setBusy(`Match ho raha hai… ${i + 1}/${targets.length}`);
        out[c.id] = await matchClip(c, ref);
      }
      commit((p) => ({ ...p, clips: p.clips.map((c) => (out[c.id] ? { ...c, color: out[c.id] } : c)) }));
      toast(all ? `${targets.length} clips reference jaise ho gaye (Undo se wapas)` : 'Clip reference jaisa ho gaya (Undo se wapas)');
    } catch (e) {
      toast(`Match nahi hua: ${(e as Error).message ?? e}`);
    } finally {
      setBusy('');
    }
  };

  const saveLut = async () => {
    const lut = bakeGrade(g, user, 33);
    const m = project.media.find((x) => x.id === clip.mediaId);
    const name = `${(project.name || 'TFS').replace(/[^\w-]+/g, '_')}_${(m?.name ?? 'grade').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_')}.cube`;
    const text = `TITLE "${name.replace('.cube', '')}"\n# TFS Pro grade (sliders, wheels, curves, qualifiers, Color Match, nodes)\n${cubeText(lut)}`;
    if (await saveTextFile(name, text)) toast('LUT save ho gaya: Resolve, Premiere, CapCut ya camera monitor mein use karo');
  };

  return (
    <div className="match-panel">
      <div className="panel-head"><h2>Color Match</h2></div>
      <p className="hint">Reference grade do. Clip ka exposure aur white balance pehle normal hoga, phir look match hoga.</p>
      <div className="ref-box">
        {ref?.thumb ? <img src={ref.thumb} alt="" /> : <div className="ref-empty">{ref ? '▣' : '?'}</div>}
        <div style={{ minWidth: 0 }}>
          <div className="ellipsis"><b>Reference:</b> {ref?.name ?? 'koi nahi'}</div>
          <div className="inline" style={{ flexWrap: 'wrap' }}>
            <button className="btn small" onClick={async () => {
              try {
                const r = await pickReferenceImage();
                if (r) chooseRef({ name: r.name, stats: statsOf(r.px), thumb: r.thumb });
              } catch (e) {
                toast(String((e as Error).message ?? e));
              }
            }}>Picture chuno</button>
            {others.length > 0 && (
              <select aria-label="Reference clip" value="" onChange={(e) => void fromClip(e.target.value)}>
                <option value="">Ya ek clip…</option>
                {others.map((c, i) => <option key={c.id} value={c.id}>{i + 1}. {project.media.find((m) => m.id === c.mediaId)?.name}</option>)}
              </select>
            )}
          </div>
        </div>
      </div>
      <Slider label="Strength" unit="%" value={strength} min={0} max={100} step={1} reset={80} onChange={(v, f) => {
        setStrength(v);
        if (g.match) editGrade(clip.id, (x) => ({ ...x, match: x.match && { ...x.match, strength: v / 100 } }), f);
      }} />
      <label className="check"><input type="checkbox" checked={skin} onChange={(e) => {
        setSkin(e.target.checked);
        if (g.match) editGrade(clip.id, (x) => ({ ...x, match: x.match && { ...x.match, skin: e.target.checked } }), true);
      }} /> Skin tone protection</label>
      <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto exposure / WB first</label>
      <button className="btn primary" disabled={!ref || !!busy} onClick={() => void run(false)}>Match this clip</button>
      <button className="btn" disabled={!ref || !!busy || !others.length} onClick={() => void run(true)}>Match all clips ({others.length + 1})</button>
      {g.match && <button className="btn small" onClick={() => editGrade(clip.id, (x) => ({ ...x, match: undefined }), true)}>Match hatao ({g.match.ref})</button>}
      {busy && <p className="hint">{busy}</p>}
      <hr />
      <button className="btn" onClick={() => void saveLut()}>Save as LUT (.cube)</button>
      <p className="hint dim">Poora grade ek .cube file mein: Client Kit mein daalo ya doosre software mein use karo.</p>
    </div>
  );
}

function NodeSliders({ clipId, node, c }: { clipId: string; node: number; c: Correction }) {
  return (
    <div className="node-sliders">
      {SLIDERS.map((s) => (
        <Slider key={s.key} label={s.label} unit={s.unit} value={c[s.key] * s.scale} min={s.min} max={s.max} step={s.step} reset={0}
          onChange={(v, f) => editNode(clipId, node, () => ({ [s.key]: v / s.scale }), f)} />
      ))}
    </div>
  );
}

/** The Color workspace (DaVinci style): nodes, preview with before / after, Color Match, tools, scopes, clips. */
export function ColorPage() {
  const clip = useColorClip();
  const node = useStore((s) => s.colorNode);
  const split = useStore((s) => s.gradeSplit);
  const bypass = useStore((s) => s.gradeBypass);
  const [tool, setTool] = useState<Tool>('wheels');
  const g = clip ? gradeOf(clip) : undefined;
  const n = g ? nodeOf(g, node) ?? g : undefined;
  const nodeNo = g && nodeOf(g, node) ? node : 1;
  const aspect = useStore((s) => s.project.aspect);
  const size = ASPECT_SIZE[aspect];
  const vertical = useStore((s) => isVerticalLayout(s.layout, aspect));
  const previewW = useStore((s) => s.sizes.previewW);

  return (
    <div className={`color-page${vertical ? ' vertical' : ''}`} style={vertical ? { gridTemplateColumns: `230px minmax(0, 1fr) 300px ${previewW}px` } : undefined}>
      <aside className="cp-nodes">{clip ? <NodeList clip={clip} /> : <div className="hint" style={{ padding: 12 }}>Neeche clip strip se ek clip chuno.</div>}</aside>
      <div className="cp-preview">
        <div className="cp-bar">
          <div className="seg" role="group" aria-label="Before and after">
            <button aria-pressed={!split && !bypass} onClick={() => setState({ gradeSplit: false, gradeBypass: false })}>After</button>
            <button aria-pressed={split} onClick={() => setState({ gradeSplit: !split, gradeBypass: false })}>Before / After</button>
            <button aria-pressed={bypass} onClick={() => setState({ gradeBypass: !bypass, gradeSplit: false })}>Before</button>
          </div>
          <span className="hint dim">Rec.709 · grade ek LUT mein: preview = export</span>
        </div>
        <Preview vertical={false} />
        {vertical && <Resizer size="previewW" axis="x" sign={-1} min={320} max={900} label="Resize preview width" style={{ left: -3 }} />}
      </div>
      <aside className="cp-match">{clip ? <MatchPanel clip={clip} /> : null}</aside>
      <ClipStrip current={clip} />
      <section className="cp-tools">
        <div className="cp-tools-head">
          <div className="seg" role="group" aria-label="Color tools">
            {TOOLS.map(([id, label]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}
          </div>
          {clip && g && <span className="pill info">Node {String(nodeNo).padStart(2, '0')} · {nodeNo === 1 ? 'Primary' : g.nodes![nodeNo - 2].name}</span>}
        </div>
        {!clip || !g || !n ? (
          <p className="hint">Clip select karo (neeche strip ya Edit page ki timeline se).</p>
        ) : tool === 'wheels' ? (
          <WheelsPanel clipId={clip.id} node={nodeNo} c={n} />
        ) : tool === 'curves' ? (
          <CurvesPanel clipId={clip.id} node={nodeNo} c={n} />
        ) : tool === 'hsl' ? (
          <QualifierPanel clipId={clip.id} node={nodeNo} c={n} grade={g} />
        ) : tool === 'window' ? (
          <WindowPanel clipId={clip.id} node={nodeNo} g={g} W={size.w} H={size.h} tracked={!!clip.tracking?.path.length} />
        ) : nodeNo === 1 ? (
          <div className="cp-primary"><ColorPanel clip={clip} /></div>
        ) : (
          <NodeSliders clipId={clip.id} node={nodeNo} c={n} />
        )}
      </section>
      <section className="cp-scopes"><Scopes clip={clip} /></section>
    </div>
  );
}
