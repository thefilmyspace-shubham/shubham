// Free fonts that ship with the app (public/fonts, OFL). Preview loads them with @font-face,
// export finds the same files, so text looks the same on every computer.
export interface AppFont {
  family: string;
  /** Has Devanagari as well as Latin (Hinglish in one font). */
  hindi: boolean;
  files: { regular?: string; bold?: string };
  note: string;
}

export const APP_FONTS: AppFont[] = [
  { family: 'Baloo 2', hindi: true, files: { regular: 'Baloo2-Regular.ttf', bold: 'Baloo2-ExtraBold.ttf' }, note: 'Desi Bold, Hinglish reels' },
  { family: 'Poppins', hindi: true, files: { regular: 'Poppins-Regular.ttf', bold: 'Poppins-ExtraBold.ttf' }, note: 'Clean, Hindi + English' },
  { family: 'Montserrat', hindi: false, files: { bold: 'Montserrat-ExtraBold.ttf' }, note: 'Bold captions' },
  { family: 'Anton', hindi: false, files: { regular: 'Anton-Regular.ttf' }, note: 'Tall headlines' },
  { family: 'Bebas Neue', hindi: false, files: { regular: 'BebasNeue-Regular.ttf' }, note: 'Capital titles' },
];

/** The bundled file for a family, or undefined when it is not one of ours. */
export function appFontFile(family: string, bold: boolean): string | undefined {
  const f = APP_FONTS.find((x) => x.family.toLowerCase() === family.trim().toLowerCase());
  if (!f) return undefined;
  return (bold ? f.files.bold ?? f.files.regular : f.files.regular ?? f.files.bold);
}
