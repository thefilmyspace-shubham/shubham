// Small inline SVG icons (no icon font needed offline).
const P = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true } as const;

export const IconPlay = () => (
  <svg {...P} fill="currentColor" stroke="none"><path d="M4 2 L14 8 L4 14 Z" /></svg>
);
export const IconPause = () => (
  <svg {...P} fill="currentColor" stroke="none"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg>
);
export const IconLock = ({ open }: { open?: boolean }) => (
  <svg {...P}><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d={open ? 'M5.5 7V5a2.5 2.5 0 0 1 5-0.5' : 'M5.5 7V5a2.5 2.5 0 0 1 5 0v2'} /></svg>
);
export const IconEye = ({ off }: { off?: boolean }) => (
  <svg {...P}><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" />{off && <path d="M2 14 14 2" />}</svg>
);
export const IconSpeaker = ({ off }: { off?: boolean }) => (
  <svg {...P}><path d="M2.5 6h2.5l3.5-3v10l-3.5-3H2.5z" />{off ? <path d="M11 6l3.5 4M14.5 6 11 10" /> : <path d="M11 5.5a3.5 3.5 0 0 1 0 5" />}</svg>
);
export const IconUndo = () => (
  <svg {...P}><path d="M4 6h6a3.5 3.5 0 0 1 0 7H6" /><path d="M6.5 3.5 4 6l2.5 2.5" /></svg>
);
export const IconRedo = () => (
  <svg {...P}><path d="M12 6H6a3.5 3.5 0 0 0 0 7h4" /><path d="M9.5 3.5 12 6 9.5 8.5" /></svg>
);
export const IconSplit = () => (
  <svg {...P}><path d="M8 1.5v13" /><path d="M2 5h4v6H2zM10 5h4v6h-4z" /></svg>
);
export const IconTrash = () => (
  <svg {...P}><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" /></svg>
);
export const IconMarker = () => (
  <svg {...P}><path d="M4 2h8v8l-4 4-4-4z" /></svg>
);
export const IconMagnet = () => (
  <svg {...P}><path d="M3 2.5v5a5 5 0 0 0 10 0v-5h-3v5a2 2 0 0 1-4 0v-5z" /></svg>
);
export const IconSnap = () => (
  <svg {...P}><path d="M8 1.5v13M2 8h4M10 8h4" /></svg>
);
export const IconLink = () => (
  <svg {...P}><path d="M6.5 9.5l3-3M5 7.5 3.5 9a2.5 2.5 0 0 0 3.5 3.5L8.5 11M11 8.5 12.5 7A2.5 2.5 0 0 0 9 3.5L7.5 5" /></svg>
);
export const IconAxis = () => (
  <svg {...P}><rect x="2" y="2" width="12" height="12" rx="1" /><path d="M8 2v12M2 8h12" /></svg>
);
export const IconPointer = () => (
  <svg {...P}><path d="M3.5 2l9 5.5-4 1 2.5 4.5-1.8 1-2.5-4.5-3.2 3z" /></svg>
);
export const IconBlade = () => (
  <svg {...P}><path d="M2.5 13.5L11 5l1.5-3 1.5 1.5-3 1.5" /><path d="M5 11l-1.5-1.5M9.5 3.5l3 3" /></svg>
);
export const IconKeyboard = () => (
  <svg {...P}><path d="M1.5 4h13v8h-13z" /><path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6" /></svg>
);
export const IconHome = () => (
  <svg {...P}><path d="M2 7.5L8 2.5l6 5M3.5 6.5v7h3.5v-4h2v4h3.5v-7" /></svg>
);
export const IconDeleteLeft = () => (
  <svg {...P}><path d="M10 2v12" /><path d="M2 5h5v6H2z" strokeDasharray="2 1.5" /><path d="M12.5 6 14 8l-1.5 2" /></svg>
);
export const IconDeleteRight = () => (
  <svg {...P}><path d="M6 2v12" /><path d="M9 5h5v6H9z" strokeDasharray="2 1.5" /><path d="M3.5 6 2 8l1.5 2" /></svg>
);
export const IconFreeze = () => (
  <svg {...P}><path d="M8 1.5v13M2.4 4.8l11.2 6.4M2.4 11.2l11.2-6.4" /><path d="M6.5 2.5 8 4l1.5-1.5M6.5 13.5 8 12l1.5 1.5" /></svg>
);
export const IconMirror = () => (
  <svg {...P}><path d="M8 1.5v13" strokeDasharray="1.5 1.5" /><path d="M6 4 2 12h4zM10 4l4 8h-4z" /></svg>
);
export const IconRotate = () => (
  <svg {...P}><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M12 1.5v3h-3" /></svg>
);
export const IconBeats = () => (
  <svg {...P}><path d="M1.5 8h2l1.5-4 2 8 2-10 2 9 1.5-3h2" /></svg>
);
export const IconZoomIn = () => (
  <svg {...P}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14M5 7h4M7 5v4" /></svg>
);
export const IconZoomOut = () => (
  <svg {...P}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14M5 7h4" /></svg>
);
export const IconFit = () => (
  <svg {...P}><path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3" /><path d="M5 8h6" /></svg>
);
export const IconSkim = () => (
  <svg {...P}><path d="M8 1.5v13" /><path d="M5.5 3h5" /><path d="M2 8.5l2-2M14 8.5l-2-2" /></svg>
);
export const IconCaptions = () => (
  <svg {...P}><rect x="1.5" y="3" width="13" height="10" rx="2" /><path d="M7 6.5a2 2 0 1 0 0 3M12 6.5a2 2 0 1 0 0 3" /></svg>
);
export const IconCamera = () => (
  <svg {...P}><rect x="1.5" y="4.5" width="9" height="7" rx="1.5" /><path d="M10.5 7 14.5 5v6l-4-2" /></svg>
);
