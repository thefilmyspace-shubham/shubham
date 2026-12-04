import { useRef } from 'react';
import { getState, setState, UiSizes } from '../store';

interface Props {
  size: keyof UiSizes;
  axis: 'x' | 'y';
  /** +1 when dragging right/down makes the panel bigger, -1 when it makes it smaller. */
  sign: 1 | -1;
  min: number;
  max: number;
  label: string;
  style: React.CSSProperties;
}

/** Drag handle (also keyboard: arrow keys) that resizes one panel. */
export function Resizer({ size, axis, sign, min, max, label, style }: Props) {
  const drag = useRef<{ start: number; val: number } | null>(null);
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const set = (v: number) => setState((s) => ({ sizes: { ...s.sizes, [size]: clamp(v) } }));
  return (
    <button
      type="button"
      className={`rz ${axis}`}
      aria-label={label}
      style={style}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { start: axis === 'x' ? e.clientX : e.clientY, val: getState().sizes[size] };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        set(d.val + sign * ((axis === 'x' ? e.clientX : e.clientY) - d.start));
      }}
      onPointerUp={() => (drag.current = null)}
      onKeyDown={(e) => {
        const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 16 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -16 : 0;
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        set(getState().sizes[size] + sign * step);
      }}
    />
  );
}
