// Spelling check for text and captions: English (Hunspell dictionary) + Roman Hinglish words +
// the client's brand / product words. Devanagari, numbers, @handles, #tags and links are skipped.
import { COMMON_ROMAN } from './hinglish';

export interface Speller {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

export interface SpellIssue {
  word: string;
  start: number;
  end: number;
  suggestions: string[];
}

/** Roman Hinglish people write in reels (plus every spelling the transliterator makes for common words). */
export const HINGLISH_WORDS = new Set(
  `${COMMON_ROMAN.join(' ')}
  likho likha likhe likhi likhna likhte padho padha suno suna karo kiya kijiye
  aap aapka aapki aapke aaj aaja aaye aayi aaya abhi accha acha achha achhi acche agar agla agle aise aisa aisi ajeeb
  apna apni apne apun arre are arey baat baatein bahut bhai bhaiya bhi bilkul bas bata batao bataya batana bhool bolo
  bola boli bole bolna bura chahiye chal chalo chalte chai dekh dekho dekha dekhna dekhte dil din dost doston dono
  dus ek fir phir ghar gaya gayi gaye hai hain haan hum humara humari hamara hamari hamesha ho hoga hogi honge hua hui
  hue hum isme iska iski iske ja jaa jaana jab jaldi jo jaisa jaise jaisi kab kaise kaisa kaisi kahan kaha kahi kal
  kam karo kar karna karte karti karta karein karega karenge kitna kitni kitne kuch kya kyun kyunki le lekin lo log
  logon maa mai main mein mera meri mere mujhe naam nahi nahin naya nayi naye pata paisa paise pehle pe par pura
  poora puri poori raha rahi rahe sab sabse sach sahi sakta sakti sakte samajh se shuru suno tab tak tera teri tere
  thoda thodi tha thi the toh tu tum tumhara tumhari tumhe unka unki unke uska uski uske wala wali wale wo woh ya
  yaar yahan yeh ye zindagi zaroor zara khana khaana mast jhakaas bindaas desi dhamaka dhamaal jugaad shaadi mehndi
  sangeet haldi baraat dulha dulhan pyaar ishq dhanyavaad namaste namaskar shukriya swagat diwali holi rakhi navratri
  garba dandiya chaat samosa biryani paratha lassi thali dosa idli vada pav bhaji gulab jamun mithai halwa ladoo laddu
  kurta saree lehenga dupatta mandir masjid gurudwara bazaar mela gaon sheher dukaan offer`
    .split(/\s+/)
    .filter(Boolean),
);

const WORD = /[A-Za-z][A-Za-z'’]*/g;
// Links, domains, @handles, #tags and anything with a digit ("4K", "50%", "x2") are not words.
const SKIP = /(https?:\/\/\S+|www\.\S+|\b[\w-]+\.(?:com|in|co|net|org|io|app|me|shop|store|ai)\b\S*|[@#][\w.]+|\S*\d\S*)/gi;

/** Words worth checking, with where they are in the text. */
export function words(text: string): { word: string; start: number; end: number }[] {
  const masked = text.replace(SKIP, (m) => ' '.repeat(m.length));
  const out: { word: string; start: number; end: number }[] = [];
  for (const m of masked.matchAll(WORD)) {
    const word = m[0].replace(/[’']+$/, '').replace(/’/g, "'");
    if (word.length < 2) continue;
    out.push({ word, start: m.index!, end: m.index! + word.length });
  }
  return out;
}

/** True when the word is fine: dictionary, Hinglish, the user's words, or a short ALL-CAPS name (TFS, DJI, 3 letters). */
export function wordOk(word: string, sp: Speller, own: Set<string>): boolean {
  const lower = word.toLowerCase();
  if (own.has(lower) || HINGLISH_WORDS.has(lower)) return true;
  if (word.length <= 3 && word === word.toUpperCase()) return true;
  if (sp.correct(word) || sp.correct(lower)) return true;
  // CAPITAL captions: check as normal case ("TRANSFORMATION" -> "Transformation").
  if (word === word.toUpperCase() && sp.correct(lower[0].toUpperCase() + lower.slice(1))) return true;
  return false;
}

/** The misspelt words in a text, with suggestions in the same case as the word. */
export function checkText(text: string, sp: Speller, own: Set<string> = new Set()): SpellIssue[] {
  const out: SpellIssue[] = [];
  for (const w of words(text)) {
    if (wordOk(w.word, sp, own)) continue;
    const upper = w.word.length > 1 && w.word === w.word.toUpperCase();
    const cap = !upper && w.word[0] === w.word[0].toUpperCase();
    const sugg = sp
      .suggest(upper ? w.word.toLowerCase() : w.word)
      .slice(0, 4)
      .map((s) => (upper ? s.toUpperCase() : cap ? s[0].toUpperCase() + s.slice(1) : s));
    out.push({ ...w, suggestions: sugg });
  }
  return out;
}

/** Replace one issue's word. */
export const fixWord = (text: string, issue: SpellIssue, word: string) => text.slice(0, issue.start) + word + text.slice(issue.end);
