// ElevenLabs (voice-over, sound effects, music) and AudD (song finder): requests and answers.
// Pure, so the shapes are tested offline.

export const EL_API = 'https://api.elevenlabs.io';

export interface Voice {
  id: string;
  name: string;
  /** "male · indian · narration" */
  meta: string;
  preview?: string;
}

export const TTS_MODELS: { id: string; name: string }[] = [
  { id: 'eleven_multilingual_v2', name: 'Multilingual v2 (Hindi / Hinglish, best)' },
  { id: 'eleven_flash_v2_5', name: 'Flash v2.5 (tez, sasta)' },
  { id: 'eleven_v3', name: 'v3 (expressive)' },
];

export function parseVoices(json: unknown): Voice[] {
  const list = (json as { voices?: unknown[] })?.voices;
  if (!Array.isArray(list)) return [];
  return list
    .map((v) => v as { voice_id?: string; name?: string; category?: string; labels?: Record<string, string>; preview_url?: string })
    .filter((v) => v.voice_id && v.name)
    .map((v) => ({
      id: v.voice_id!,
      name: v.name!,
      meta: [v.labels?.gender, v.labels?.accent, v.labels?.use_case ?? v.labels?.description, v.category === 'cloned' ? 'aapki clone' : '']
        .filter(Boolean)
        .join(' · '),
      preview: v.preview_url,
    }))
    .sort((a, b) => Number(b.meta.includes('clone')) - Number(a.meta.includes('clone')) || a.name.localeCompare(b.name));
}

export interface TtsOptions {
  voice: string;
  model: string;
  /** 0..1: low = more expressive, high = steady. */
  stability: number;
  /** 0..1: how close to the original voice. */
  similarity: number;
  /** 0.7..1.2 */
  speed: number;
}

export function ttsRequest(text: string, o: TtsOptions): { url: string; body: unknown } {
  return {
    url: `${EL_API}/v1/text-to-speech/${encodeURIComponent(o.voice)}?output_format=mp3_44100_128`,
    body: {
      text,
      model_id: o.model,
      voice_settings: { stability: o.stability, similarity_boost: o.similarity, speed: o.speed },
    },
  };
}

export function sfxRequest(prompt: string, seconds: number | null): { url: string; body: unknown } {
  return {
    url: `${EL_API}/v1/sound-generation?output_format=mp3_44100_128`,
    body: seconds ? { text: prompt, duration_seconds: Math.min(30, Math.max(0.5, seconds)) } : { text: prompt },
  };
}

export function musicRequest(prompt: string, seconds: number, instrumental: boolean): { url: string; body: unknown } {
  return {
    url: `${EL_API}/v1/music?output_format=mp3_44100_128`,
    body: { prompt, music_length_ms: Math.round(Math.min(300, Math.max(10, seconds)) * 1000), force_instrumental: instrumental },
  };
}

/** A short, safe file name from the start of a text: "vo-namaste-doston-1733400000.mp3". */
export function genFileName(prefix: string, text: string): string {
  const words = text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 5).join('-');
  return `${prefix}-${words || 'clip'}-${Date.now().toString(36)}.mp3`;
}

/** Readable reason from an ElevenLabs error (statuses come back as they are). */
export function elError(status: number, body: string): string {
  if (status === 401) return 'ElevenLabs key galat hai (Settings › API keys)';
  let detail = '';
  try {
    const j = JSON.parse(body);
    const d = j.detail ?? j;
    detail = typeof d === 'string' ? d : d.message ?? d.status ?? JSON.stringify(d);
  } catch {
    detail = body.slice(0, 200);
  }
  if (status === 402 || /quota|credit/i.test(detail)) return `ElevenLabs credits khatam / plan mein nahi: ${detail}`;
  return `ElevenLabs ${status}: ${detail}`;
}

export interface SongMatch {
  title: string;
  artist: string;
  album?: string;
  released?: string;
  label?: string;
  /** Where in the song the snippet is ("01:23"). */
  at?: string;
  links: { name: string; url: string }[];
}

/** AudD answer → the song, null if nothing matched; throws with AudD's message on an error. */
export function parseAudd(json: unknown): SongMatch | null {
  const j = json as { status?: string; error?: { error_message?: string; error_code?: number }; result?: Record<string, unknown> | null };
  if (j?.status === 'error') {
    const code = j.error?.error_code;
    throw new Error(code === 900 || code === 901 ? 'AudD token galat hai ya limit khatam (Settings › API keys)' : `AudD: ${j.error?.error_message ?? 'error'}`);
  }
  const r = j?.result;
  if (!r) return null;
  const s = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const links: SongMatch['links'] = [];
  const spotify = (r.spotify as { external_urls?: { spotify?: string } })?.external_urls?.spotify;
  if (spotify) links.push({ name: 'Spotify', url: spotify });
  const apple = (r.apple_music as { url?: string })?.url;
  if (apple) links.push({ name: 'Apple Music', url: apple });
  if (s(r.song_link)) links.push({ name: 'Sab jagah', url: s(r.song_link)! });
  return { title: s(r.title) ?? '?', artist: s(r.artist) ?? '?', album: s(r.album), released: s(r.release_date), label: s(r.label), at: s(r.timecode), links };
}

// ---- Humming search (ACRCloud, the user's own "Humming" project) ----

export interface AcrCreds {
  host: string;
  key: string;
  secret: string;
}

/** The saved ACRCloud setting: "host | access key | access secret". Null when something is missing. */
export function parseAcrCreds(v: string): AcrCreds | null {
  const [host, key, secret] = v.split('|').map((x) => x.trim());
  if (!host || !key || !secret) return null;
  const h = host.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase();
  if (!/^[a-z0-9.-]+\.acrcloud\.com$/.test(h)) return null;
  return { host: h, key, secret };
}

/** What ACRCloud signs (HMAC-SHA1 with the access secret, base64). */
export const acrStringToSign = (key: string, timestamp: number) => ['POST', '/v1/identify', key, 'audio', '1', String(timestamp)].join('\n');

export interface HumMatch extends SongMatch {
  /** 0..100: how close the humming is. */
  score: number;
}

/** ACRCloud answer → the closest songs (humming first), [] when nothing matched; throws on errors. */
export function parseAcr(json: unknown): HumMatch[] {
  const j = json as { status?: { code?: number; msg?: string }; metadata?: Record<string, unknown> };
  const code = j?.status?.code;
  if (code === 1001) return [];
  if (code !== 0) {
    const why = code === 3001 || code === 3014 ? 'ACRCloud key / secret galat hai' : code === 3003 || code === 3015 ? 'ACRCloud ki limit khatam' : `ACRCloud: ${j?.status?.msg ?? 'error'}`;
    throw new Error(why);
  }
  const list = [...((j.metadata?.humming as unknown[]) ?? []), ...((j.metadata?.music as unknown[]) ?? [])];
  const s = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const seen = new Set<string>();
  const out: HumMatch[] = [];
  for (const raw of list) {
    const r = raw as Record<string, unknown>;
    const title = s(r.title) ?? '?';
    const artist = ((r.artists as { name?: string }[]) ?? []).map((a) => a?.name).filter(Boolean).join(', ') || '?';
    const id = `${title}|${artist}`.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const links: SongMatch['links'] = [];
    const ext = r.external_metadata as { spotify?: { track?: { id?: string } }; youtube?: { vid?: string } } | undefined;
    if (ext?.spotify?.track?.id) links.push({ name: 'Spotify', url: `https://open.spotify.com/track/${ext.spotify.track.id}` });
    if (ext?.youtube?.vid) links.push({ name: 'YouTube', url: `https://www.youtube.com/watch?v=${ext.youtube.vid}` });
    const score = typeof r.score === 'number' ? (r.score <= 1 ? r.score * 100 : r.score) : 0;
    out.push({ title, artist, album: s((r.album as { name?: string })?.name), released: s(r.release_date), label: s(r.label), links, score: Math.round(score) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

/** base64(HMAC-SHA1(secret, text)), as ACRCloud wants it. */
export async function acrSignature(secret: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
  return btoa(String.fromCharCode(...sig));
}
