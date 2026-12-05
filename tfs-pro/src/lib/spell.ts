// Loads the spell checker once (about 0.5 MB English dictionary, from the app itself, no internet)
// and keeps the user's own words: this computer's list plus the client's Client Kit dictionary.
import nspell from 'nspell';
import affUrl from '../../node_modules/dictionary-en/index.aff?url';
import dicUrl from '../../node_modules/dictionary-en/index.dic?url';
import { useEffect, useState } from 'react';
import { checkText, SpellIssue, Speller } from '../model/spell';
import { Project } from '../model/types';
import { getState, useStore } from '../store';
import { currentClient } from '../home';

let loading: Promise<Speller> | null = null;

export function loadSpeller(): Promise<Speller> {
  if (!loading) {
    loading = (async () => {
      const [aff, dic] = await Promise.all([fetch(affUrl).then((r) => r.text()), fetch(dicUrl).then((r) => r.text())]);
      return nspell({ aff, dic });
    })();
    loading.catch(() => (loading = null));
  }
  return loading;
}

const OWN_KEY = 'tfs.dictionary';

export function ownWords(): string[] {
  try {
    return JSON.parse(localStorage.getItem(OWN_KEY) ?? '[]');
  } catch {
    return [];
  }
}

/** This computer's words plus the current client's dictionary, lower case. */
export function knownWords(): Set<string> {
  const kit = currentClient()?.kit.dictionary ?? [];
  return new Set([...ownWords(), ...kit].map((w) => w.toLowerCase()));
}

/** "Dictionary mein daalo": remembered on this computer (and in the client's kit when there is one). */
export function addWord(word: string, toClient: (w: string) => void) {
  const w = word.toLowerCase();
  if (currentClient()) toClient(w);
  else localStorage.setItem(OWN_KEY, JSON.stringify([...new Set([...ownWords(), w])]));
  // Let open panels re-check.
  window.dispatchEvent(new Event('tfs-dictionary'));
}

export interface ProjectIssue extends SpellIssue {
  clipId: string;
  text: string;
}

/** Every misspelt word in the project's text and captions. */
export async function checkProject(p: Project): Promise<ProjectIssue[]> {
  const sp = await loadSpeller();
  const own = knownWords();
  const out: ProjectIssue[] = [];
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    if (!c.text || c.disabled) continue;
    for (const i of checkText(c.text.text, sp, own)) out.push({ ...i, clipId: c.id, text: c.text.text });
  }
  return out;
}

/** Issues in one text, re-checked when it or the dictionary changes. */
export function useSpelling(text: string | undefined): SpellIssue[] {
  const [issues, setIssues] = useState<SpellIssue[]>([]);
  const [tick, setTick] = useState(0);
  const libVersion = useStore((s) => s.library);
  useEffect(() => {
    const on = () => setTick((t) => t + 1);
    window.addEventListener('tfs-dictionary', on);
    return () => window.removeEventListener('tfs-dictionary', on);
  }, []);
  useEffect(() => {
    if (!text) return setIssues([]);
    let live = true;
    loadSpeller().then((sp) => live && setIssues(checkText(text, sp, knownWords())), () => undefined);
    return () => {
      live = false;
    };
  }, [text, tick, libVersion]);
  return issues;
}

export const projectNow = () => getState().project;
