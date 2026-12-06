// Online services connected with the user's own keys. Keys live in this computer's storage only and
// are sent only to their own service. On the desktop the requests go through Rust (no browser CORS
// limits, only allowed hosts); the browser preview uses fetch where the service allows it.
import { MediaItem } from '../model/types';
import { importFiles, importPaths, isDesktop } from './platform';

export type KeyId = 'pexels' | 'pixabay' | 'freepik' | 'elevenlabs' | 'audd' | 'acrcloud' | 'higgsfield' | 'comfyui';

export const KEYS: { id: KeyId; name: string; what: string; url: string; placeholder: string }[] = [
  { id: 'pexels', name: 'Pexels', what: 'Free stock video / photo (B-roll)', url: 'https://www.pexels.com/api/', placeholder: 'API key' },
  { id: 'pixabay', name: 'Pixabay', what: 'Free stock video / photo (B-roll)', url: 'https://pixabay.com/api/docs/', placeholder: 'API key' },
  { id: 'freepik', name: 'Freepik', what: 'Paid stock (har download pe credits)', url: 'https://www.freepik.com/api', placeholder: 'API key' },
  { id: 'elevenlabs', name: 'ElevenLabs', what: 'Voice-over, SFX, music (credits)', url: 'https://elevenlabs.io/app/settings/api-keys', placeholder: 'xi-api-key' },
  { id: 'audd', name: 'AudD', what: 'Song Finder (gaana pehchano)', url: 'https://dashboard.audd.io/', placeholder: 'api_token' },
  { id: 'acrcloud', name: 'ACRCloud', what: 'Gungunake gaana dhundo (Humming project)', url: 'https://console.acrcloud.com/', placeholder: 'host | access key | access secret' },
  { id: 'higgsfield', name: 'Higgsfield API', what: 'AI image / video (Higgsfield ke API dollars, plan ke credits nahi)', url: 'https://cloud.higgsfield.ai/', placeholder: 'api key id : api key secret' },
  { id: 'comfyui', name: 'ComfyUI (local)', what: 'Apne PC pe AI image / video (free)', url: 'https://github.com/comfyanonymous/ComfyUI', placeholder: 'http://127.0.0.1:8188' },
];

const slot = (id: KeyId) => `tfs.key.${id}`;
export const getKey = (id: KeyId) => localStorage.getItem(slot(id))?.trim() ?? '';
export function setKey(id: KeyId, v: string) {
  if (v.trim()) localStorage.setItem(slot(id), v.trim());
  else localStorage.removeItem(slot(id));
  window.dispatchEvent(new Event('tfs-keys'));
}

const core = () => import('@tauri-apps/api/core');

export interface Reply {
  status: number;
  body: string;
}

/** A request whose answer is text / JSON. */
export async function webText(method: 'GET' | 'POST', url: string, headers: [string, string][] = [], body?: unknown): Promise<Reply> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  if (isDesktop) {
    const { invoke } = await core();
    return invoke<Reply>('web_text', { method, url, headers, body: text ?? null });
  }
  const r = await fetch(url, { method, headers: [...headers, ...(text ? [['Content-Type', 'application/json'] as [string, string]] : [])], body: text });
  return { status: r.status, body: await r.text() };
}

export async function webJson<T = unknown>(method: 'GET' | 'POST', url: string, headers: [string, string][] = [], body?: unknown): Promise<{ status: number; json: T | null; body: string }> {
  const r = await webText(method, url, headers, body);
  let json: T | null = null;
  try {
    json = JSON.parse(r.body) as T;
  } catch {
    // not JSON
  }
  return { status: r.status, json, body: r.body };
}

/**
 * Download (or generate) a file and bring it into the project's media.
 * Desktop: saved to Downloads/TFS Pro/<folder>; the browser preview keeps it in memory.
 */
export async function fetchMedia(
  opts: { method?: 'GET' | 'POST'; url: string; headers?: [string, string][]; body?: unknown; folder: string; name: string; reuse?: boolean },
): Promise<MediaItem[]> {
  const method = opts.method ?? 'GET';
  const text = opts.body === undefined ? null : JSON.stringify(opts.body);
  if (isDesktop) {
    const { invoke } = await core();
    const path = await invoke<string>('web_save', {
      method, url: opts.url, headers: opts.headers ?? [], body: text, folder: opts.folder, name: opts.name, reuse: opts.reuse ?? true,
    });
    return importPaths([path]);
  }
  const r = await fetch(opts.url, { method, headers: [...(opts.headers ?? []), ...(text ? [['Content-Type', 'application/json'] as [string, string]] : [])], body: text ?? undefined });
  if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 200)}`);
  const blob = await r.blob();
  return importFiles([new File([blob], opts.name, { type: blob.type })]);
}

/** Upload a file with form fields (desktop: from its path). */
export async function webUpload(url: string, fields: [string, string][], fileField: string, path: string): Promise<Reply> {
  if (!isDesktop) throw new Error('Ye desktop app mein chalta hai');
  const { invoke } = await core();
  return invoke<Reply>('web_upload', { url, fields, fileField, path });
}

/** A short MP3 of part of a media file (desktop). */
export async function audioSnippet(path: string, from: number, length: number): Promise<string> {
  const { invoke } = await core();
  return invoke<string>('audio_snippet', { path, from, length });
}

/** Every media file inside these folders (desktop). */
export async function listMediaFiles(paths: string[]): Promise<string[]> {
  const { invoke } = await core();
  return invoke<string[]>('list_media', { paths });
}
