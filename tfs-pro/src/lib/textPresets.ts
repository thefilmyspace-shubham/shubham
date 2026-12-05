// The user's own text animation presets (Text Preset Builder), kept on this computer.
import { cleanFx, TextFxPreset } from '../model/textfx';
import { TextFx } from '../model/types';

const KEY = 'tfs.textPresets';

export function loadTextPresets(): TextFxPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown[];
    return raw.flatMap((r) => {
      const o = r as Partial<TextFxPreset>;
      const fx = cleanFx(o.fx);
      return fx && typeof o.id === 'string' && typeof o.name === 'string' ? [{ id: o.id, name: o.name, category: o.category || 'Mere presets', fx }] : [];
    });
  } catch {
    return [];
  }
}

const store = (list: TextFxPreset[]) => localStorage.setItem(KEY, JSON.stringify(list));

/** Save under a name; the same name in the same category is replaced. */
export function saveTextPreset(name: string, category: string, fx: TextFx): TextFxPreset[] {
  const cat = category.trim() || 'Mere presets';
  const list = loadTextPresets().filter((p) => !(p.name === name.trim() && p.category === cat));
  list.push({ id: `u-${Date.now().toString(36)}`, name: name.trim(), category: cat, fx });
  store(list);
  return list;
}

export function addTextPresets(add: TextFxPreset[]): TextFxPreset[] {
  const list = loadTextPresets();
  for (const p of add) {
    const i = list.findIndex((x) => x.name === p.name && x.category === p.category);
    if (i >= 0) list[i] = { ...p, id: list[i].id };
    else list.push(p);
  }
  store(list);
  return list;
}

export function deleteTextPreset(id: string): TextFxPreset[] {
  const list = loadTextPresets().filter((p) => p.id !== id);
  store(list);
  return list;
}
