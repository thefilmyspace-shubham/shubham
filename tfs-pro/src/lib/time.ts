/** 00:04:12 style timecode with frames (HH omitted under an hour). */
export function fmtTime(t: number, fps = 30): string {
  const total = Math.max(0, t);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const f = Math.floor((total - Math.floor(total)) * fps + 1e-6);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${h ? `${pad(h)}:` : ''}${pad(m)}:${pad(s)}:${pad(f)}`;
}

/** 0:08 style length for media cards. */
export function fmtShort(t: number): string {
  const s = Math.round(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
