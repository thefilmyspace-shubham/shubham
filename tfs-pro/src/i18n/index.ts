// UI language: Hinglish (as written in the code) or English. English comes from a dictionary of the
// app's own texts: whole strings, and patterns for texts with numbers or names in them ({0}, {1}…).
// The page is translated as it renders (text, title, placeholder, aria-label), so every panel follows
// the setting without changes in each component. The user's own content (clip names, captions, the
// preview) is never touched.
import { EN } from './en';

export type Lang = 'hi' | 'en';
const KEY = 'tfs.lang';

export function getLang(): Lang {
  try {
    return localStorage.getItem(KEY) === 'en' ? 'en' : 'hi';
  } catch {
    return 'hi';
  }
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Pattern {
  re: RegExp;
  to: string;
}
interface Table {
  exact: Map<string, string>;
  patterns: Pattern[];
}
let tables: { en: Table; hi: Table } | null = null;

/** A pattern from "a {0} b" to "c {0} d" (null when it would match almost anything). */
function pattern(a: string, b: string): Pattern | null {
  if (!/[A-Za-z]{3}/.test(a.replace(/\{\d+\}/g, ''))) return null;
  const order: number[] = [];
  const src = a
    .split(/(\{\d+\})/)
    .map((part) => {
      const m = part.match(/^\{(\d+)\}$/);
      if (!m) return esc(part);
      order.push(Number(m[1]));
      return '(.*?)';
    })
    .join('');
  const to = b.replace(/\$/g, '$$$$').replace(/\{(\d+)\}/g, (_, n) => `$${order.indexOf(Number(n)) + 1}`);
  return { re: new RegExp(`^${src}$`, 's'), to };
}

function build() {
  if (tables) return tables;
  const en: Table = { exact: new Map(), patterns: [] };
  const hi: Table = { exact: new Map(), patterns: [] };
  for (const [from, to] of Object.entries(EN)) {
    if (!to) continue;
    const f = norm(from), t = norm(to);
    if (/\{\d+\}/.test(f)) {
      const p = pattern(f, t);
      const r = pattern(t, f);
      if (p) en.patterns.push(p);
      if (r) hi.patterns.push(r);
    } else {
      en.exact.set(f, t);
      if (!hi.exact.has(t)) hi.exact.set(t, f);
    }
  }
  // Longer patterns first: they are more specific.
  for (const tb of [en, hi]) tb.patterns.sort((a, b) => b.re.source.length - a.re.source.length);
  tables = { en, hi };
  return tables;
}

/** A text in the chosen language (texts not in the dictionary stay as they are). */
export function tr(text: string, lang: Lang = getLang()): string {
  if (!text || !/[A-Za-z]/.test(text)) return text;
  const tb = build()[lang];
  const n = norm(text);
  let out = tb.exact.get(n);
  if (out === undefined) {
    for (const p of tb.patterns) {
      if (p.re.test(n)) {
        out = n.replace(p.re, p.to);
        break;
      }
    }
  }
  // Hover hints add the shortcut: "Label (Ctrl + S)".
  if (out === undefined) {
    const m = n.match(/^(.+?)(\s\([^()]{1,24}\))$/);
    if (m) {
      const head = tr(m[1], lang);
      if (head !== m[1]) out = head + m[2];
    }
  }
  if (out === undefined || out === n) return text;
  // Keep the spaces around the text (JSX joins fragments with them).
  const lead = text.match(/^\s*/)![0];
  const trail = text.match(/\s*$/)![0];
  return lead + out + trail;
}

/** Inside these, text is the user's own (or the picture): never translated. */
const SKIP = '.stage .layer, .project-name, .clip-name, .media-name, textarea, [contenteditable], [data-no-i18n], script, style';
const ATTRS = ['title', 'placeholder', 'aria-label'];

function translateNode(node: Node, lang: Lang) {
  if (node.nodeType === Node.TEXT_NODE) {
    const p = node.parentElement;
    if (!p || p.closest(SKIP)) return;
    const v = node.nodeValue ?? '';
    const t = tr(v, lang);
    if (t !== v) node.nodeValue = t;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  // The user's own text is skipped, but a text box's placeholder and hint are the app's.
  if (el.parentElement?.closest(SKIP)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v) {
      const t = tr(v, lang);
      if (t !== v) el.setAttribute(a, t);
    }
  }
  if (el.matches(SKIP)) return;
  for (const c of Array.from(el.childNodes)) translateNode(c, lang);
}

let observer: MutationObserver | null = null;
let current: Lang = 'hi';

/** Translate the page now and keep translating what React renders (call at start and on change). */
export function applyLang(lang: Lang = getLang()) {
  const was = current;
  current = lang;
  document.documentElement.lang = lang === 'en' ? 'en' : 'hi-Latn';
  if (lang === 'hi') {
    observer?.disconnect();
    observer = null;
    // Back to Hinglish: undo what is on screen now.
    if (was === 'en') translateNode(document.body, 'hi');
    return;
  }
  translateNode(document.body, 'en');
  if (observer) return;
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach((n) => translateNode(n, 'en'));
      else translateNode(m.target, 'en');
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* private mode: only for this session */
  }
  applyLang(lang);
  window.dispatchEvent(new CustomEvent('tfs-lang', { detail: lang }));
}

// Native dialogs (confirm / prompt / alert) show code strings directly: translate them too.
if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
  const w = window as unknown as { __tfsI18n?: boolean };
  if (!w.__tfsI18n) {
    w.__tfsI18n = true;
    const c = window.confirm.bind(window);
    const p = window.prompt.bind(window);
    const a = window.alert.bind(window);
    window.confirm = (msg?: string) => c(msg === undefined ? msg : tr(String(msg)));
    window.prompt = (msg?: string, def?: string) => p(msg === undefined ? msg : tr(String(msg)), def);
    window.alert = (msg?: string) => a(msg === undefined ? msg : tr(String(msg)));
  }
}
