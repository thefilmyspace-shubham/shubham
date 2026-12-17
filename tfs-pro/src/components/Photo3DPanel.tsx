import { useEffect, useRef, useState } from 'react';
import { commit, toast, useStore } from '../store';
import type { Clip } from '../model/types';
import { DEFAULT_3D, MOVES, type Move3D } from '../model/photo3d';
import { cancelRender, depthOf, loadImage, make3dClip, remove3d, Scene3D, sourcePhoto } from '../lib/photo3d';
import { isDesktop } from '../lib/platform';
import { Slider } from './Properties';
import { tr } from '../i18n';

/** 3D Photo: depth from the photo, a real camera move through it, rendered as a clip. */
export function Photo3DPanel({ clip }: { clip: Clip }) {
  const photo = useStore((s) => sourcePhoto(s.project, clip));
  const fps = useStore((s) => s.project.fps || 30);
  const [move, setMove] = useState<Move3D>(clip.photo3d?.move ?? DEFAULT_3D.move);
  const [amount, setAmount] = useState(clip.photo3d?.amount ?? DEFAULT_3D.amount);
  const [depth, setDepth] = useState(clip.photo3d?.depth ?? DEFAULT_3D.depth);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<{ text: string; pct: number } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene3D | null>(null);
  const live = useRef({ move, amount, depth });
  live.current = { move, amount, depth };
  const seconds = (clip.out - clip.in) / (clip.speed || 1);

  // A new photo: forget the old view.
  useEffect(() => {
    setReady(false);
    scene.current = null;
  }, [photo?.id]);

  // Loop the move in the small view.
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      const s = (((now - t0) / 1000) % (seconds + 0.6)) / seconds;
      const v = live.current;
      scene.current?.draw(v.move, v.amount, v.depth, Math.min(1, s));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ready, seconds]);

  if (!photo) {
    return <p className="hint">3D sirf photo pe chalta hai: timeline pe ek photo select karo.</p>;
  }

  const look = async () => {
    try {
      setStep({ text: 'Depth nikal rahe hain', pct: 0 });
      const img = await loadImage(photo.url);
      const d = await depthOf(photo.path || photo.id, img, (pct) => setStep({ text: `3D model download (ek baar): ${pct}%`, pct }));
      const cv = canvas.current!;
      const k = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
      cv.width = Math.round(img.naturalWidth * k);
      cv.height = Math.round(img.naturalHeight * k);
      scene.current = new Scene3D(cv);
      scene.current.setPhoto(img, d);
      setReady(true);
    } catch (e) {
      toast(`3D nahi bana: ${(e as Error).message ?? e}`);
    }
    setStep(null);
  };

  const make = async () => {
    try {
      await make3dClip(clip.id, { move, amount, depth }, (text, pct) => setStep({ text, pct }));
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      toast(msg === 'Cancel' ? '3D clip cancel' : `3D clip nahi bana: ${msg}`);
    }
    setStep(null);
  };

  const portrait = (photo.height ?? 1) > (photo.width ?? 1);
  return (
    <div className="photo3d">
      <div className="anim-grid" role="group" aria-label="Camera move">
        {MOVES.map((m) => (
          <button key={m.id} aria-pressed={move === m.id} title={tr(m.hint)} onClick={() => setMove(m.id)}>{m.label}</button>
        ))}
      </div>
      <Slider label="Camera kitna chale" unit="×" value={amount} min={0.5} max={2} step={0.05} reset={DEFAULT_3D.amount} onChange={(v) => setAmount(v)} />
      <Slider label="Gehraai (depth)" unit="" value={depth} min={0.2} max={1.5} step={0.05} reset={DEFAULT_3D.depth} onChange={(v) => setDepth(v)} />
      <div className="photo3d-view" style={{ aspectRatio: `${photo.width ?? 16} / ${photo.height ?? 9}`, maxWidth: portrait ? 200 : '100%' }}>
        <canvas ref={canvas} aria-label="3D preview" style={{ display: ready ? 'block' : 'none' }} />
        {!ready && (
          <button className="btn" disabled={!!step} onClick={() => void look()}>3D preview dekho</button>
        )}
      </div>
      {step && (
        <>
          <progress max={100} value={step.pct} style={{ width: '100%' }} aria-label="3D progress" />
          <div className="inline"><span className="hint" style={{ margin: 0, flex: 1 }}>{step.text}</span><button className="btn small" onClick={cancelRender}>Cancel</button></div>
        </>
      )}
      <div className="inline">
        <button className="btn primary" disabled={!!step || !isDesktop} onClick={() => void make()}>
          {clip.photo3d ? '3D clip dobara banao' : '3D clip banao'}
        </button>
        {clip.photo3d && (
          <button className="btn" disabled={!!step} onClick={() => { commit((p) => remove3d(p, clip.id)); toast('Wapas photo lag gayi'); }}>Wapas photo</button>
        )}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        <span>AI is photo ki depth nikalta hai (is computer pe; pehli baar ~50 MB model download). Phir camera asli 3D mein chalta hai: paas wali cheezein zyada khiskti hain.</span>{' '}
        <span>{`${seconds.toFixed(1)} sec × ${fps} fps ki video banti hai (Downloads › TFS Pro › 3D Photo) aur photo ki jagah lagti hai.`}</span>{' '}
        <span>Kinaaron pe (baal, haath) thoda khinchaav dikh sakta hai; zyada ho to Gehraai kam karo.</span>
      </p>
    </div>
  );
}
