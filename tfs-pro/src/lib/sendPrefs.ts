// Telegram after export (Settings › Integrations): send on its own, as a document, caption template.
// Kept on this computer only.
export interface SendPrefs {
  /** Send to the client's Telegram group as soon as the export finishes. */
  autoSend: boolean;
  /** Send as a file: Telegram keeps the exact export (no re-compression). */
  document: boolean;
  /** Caption: {client} {project} {version} {editor} {date}. */
  caption: string;
}
export const DEFAULT_SEND: SendPrefs = { autoSend: false, document: true, caption: '{client} – {project} – v{version} – {editor}' };

export function loadSend(): SendPrefs {
  try {
    return { ...DEFAULT_SEND, ...JSON.parse(localStorage.getItem('tfs.send') ?? '{}') };
  } catch {
    return { ...DEFAULT_SEND };
  }
}
export function saveSend(p: Partial<SendPrefs>) {
  localStorage.setItem('tfs.send', JSON.stringify({ ...loadSend(), ...p }));
}

export const editorName = () => localStorage.getItem('tfs.editorName') ?? '';
export const setEditorName = (n: string) => (n.trim() ? localStorage.setItem('tfs.editorName', n.trim()) : localStorage.removeItem('tfs.editorName'));

/** Export number of a project on this computer (v1, v2 …), counted when an export finishes. */
export const exportVersion = (projectId: string) => Number(localStorage.getItem(`tfs.v.${projectId}`) ?? '0');
export const bumpVersion = (projectId: string) => {
  const n = exportVersion(projectId) + 1;
  localStorage.setItem(`tfs.v.${projectId}`, String(n));
  return n;
};

export function fillCaption(template: string, v: { client?: string; project: string; version: number; editor?: string; date?: Date }): string {
  const d = v.date ?? new Date();
  return template
    .replace(/\{client\}/g, v.client ?? '')
    .replace(/\{project\}/g, v.project)
    .replace(/\{version\}/g, String(v.version))
    .replace(/\{editor\}/g, v.editor ?? '')
    .replace(/\{date\}/g, d.toISOString().slice(0, 10))
    // Empty parts leave no dangling dashes.
    .replace(/(\s*[–-]\s*)+$/g, '')
    .replace(/^(\s*[–-]\s*)+/g, '')
    .replace(/(\s[–-]\s)(\s*[–-]\s)+/g, '$1')
    .trim();
}
