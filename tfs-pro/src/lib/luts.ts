// The user's .cube LUTs: picked once, remembered in a small library, loaded on demand.
import { useEffect, useState } from 'react';
import { Lut, parseCube } from '../model/color';
import { Project } from '../model/types';
import { fileUrl, isDesktop } from './platform';

export interface LutRef {
  path: string;
  name: string;
}

const LIB_KEY = 'tfs.luts';
const cache = new Map<string, Promise<Lut>>();
/** Browser preview: LUT text by its made-up path (lost on reload). */
const browserTexts = new Map<string, string>();

export function lutLibrary(): LutRef[] {
  try {
    return JSON.parse(localStorage.getItem(LIB_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function rememberLut(ref: LutRef) {
  const list = [ref, ...lutLibrary().filter((x) => x.path !== ref.path)].slice(0, 30);
  localStorage.setItem(LIB_KEY, JSON.stringify(list));
}

export function forgetLut(path: string) {
  localStorage.setItem(LIB_KEY, JSON.stringify(lutLibrary().filter((x) => x.path !== path)));
}

const nameOf = (path: string) => (path.split(/[\\/]/).pop() ?? path).replace(/\.cube$/i, '');

/** Ask for a .cube file. Checks it parses before it is used. */
export async function pickLut(): Promise<LutRef | null> {
  let ref: LutRef | null = null;
  if (isDesktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple: false, title: 'LUT chuno (.cube)', filters: [{ name: 'LUT', extensions: ['cube', 'CUBE'] }] });
    if (typeof picked !== 'string') return null;
    ref = { path: picked, name: nameOf(picked) };
  } else {
    const file = await new Promise<File | null>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.cube';
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.click();
    });
    if (!file) return null;
    const path = `browser:${file.name}`;
    browserTexts.set(path, await file.text());
    cache.delete(path);
    ref = { path, name: nameOf(file.name) };
  }
  await loadLut(ref.path); // throws a readable message for a bad file
  rememberLut(ref);
  return ref;
}

export function loadLut(path: string): Promise<Lut> {
  let p = cache.get(path);
  if (!p) {
    p = (async () => {
      let text = browserTexts.get(path);
      if (text === undefined) {
        if (!isDesktop) throw new Error('Browser preview mein LUT dobara chunna padega');
        const res = await fetch(await fileUrl(path));
        if (!res.ok) throw new Error(`LUT file nahi mili: ${path}`);
        text = await res.text();
      }
      return parseCube(text);
    })();
    cache.set(path, p);
    p.catch(() => cache.delete(path));
  }
  return p;
}

/** Every LUT the project uses, for the export. Throws naming the first one that is missing. */
export async function loadLuts(p: Project): Promise<Record<string, Lut>> {
  const out: Record<string, Lut> = {};
  for (const c of p.clips) {
    const l = c.color?.lut;
    if (!l || out[l.path]) continue;
    try {
      out[l.path] = await loadLut(l.path);
    } catch (e) {
      throw new Error(`LUT "${l.name}" nahi khula (${e instanceof Error ? e.message : e}). Color page mein dobara chuno.`);
    }
  }
  return out;
}

/** The LUT for a path, once loaded (undefined while loading or when it fails). */
export function useLut(path: string | undefined): { lut?: Lut; error?: string } {
  const [state, setState] = useState<{ path?: string; lut?: Lut; error?: string }>({});
  useEffect(() => {
    if (!path) return;
    let live = true;
    loadLut(path).then(
      (lut) => live && setState({ path, lut }),
      (e) => live && setState({ path, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [path]);
  return path && state.path === path ? state : {};
}
