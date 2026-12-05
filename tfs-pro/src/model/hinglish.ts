// Devanagari → Roman Hinglish, the way people type it in reels ("kya baat hai", not "kyā bāt hai").
// Rules plus a list of common words. Latin text passes through unchanged.

const CONS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ळ: 'l',
  // Nukta letters, precomposed.
  क़: 'q', ख़: 'kh', ग़: 'g', ज़: 'z', ड़: 'r', ढ़: 'rh', फ़: 'f', य़: 'y',
};
/** Base letter + nukta (़). */
const NUKTA: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y' };
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऋ: 'ri', ऑ: 'o', ऍ: 'e',
};
const MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e',
};
const VIRAMA = '्';
const NUKTA_SIGN = '़';
const NASAL = new Set(['ं', 'ँ']);
const VISARGA = 'ः';
const DIGITS = '०१२३४५६७८९';

/** Words people always spell one way. */
const COMMON: Record<string, string> = {
  है: 'hai', हैं: 'hain', में: 'mein', मैं: 'main', नहीं: 'nahi', नही: 'nahi', क्या: 'kya', क्यों: 'kyun', क्यूँ: 'kyun',
  कैसे: 'kaise', कैसा: 'kaisa', कैसी: 'kaisi', यह: 'yeh', वह: 'woh', ये: 'ye', वो: 'wo', हम: 'hum', तुम: 'tum', आप: 'aap',
  और: 'aur', भी: 'bhi', तो: 'toh', हो: 'ho', हूँ: 'hoon', हूं: 'hoon', था: 'tha', थी: 'thi', थे: 'the', का: 'ka',
  की: 'ki', के: 'ke', को: 'ko', से: 'se', पर: 'par', एक: 'ek', कि: 'ki', जो: 'jo', अब: 'ab', सब: 'sab', बहुत: 'bahut',
  अच्छा: 'accha', अच्छी: 'acchi', अच्छे: 'acche', ठीक: 'theek', वाला: 'wala', वाली: 'wali', वाले: 'wale', यहाँ: 'yahan',
  यहां: 'yahan', वहाँ: 'wahan', वहां: 'wahan', कहाँ: 'kahan', कहां: 'kahan', कुछ: 'kuch', लिए: 'liye', साथ: 'saath',
  बात: 'baat', दोस्तों: 'doston', दोस्त: 'dost', आज: 'aaj', कल: 'kal', लेकिन: 'lekin', अगर: 'agar', मेरा: 'mera',
  मेरी: 'meri', मेरे: 'mere', तेरा: 'tera', तेरी: 'teri', हमारा: 'hamara', हमारी: 'hamari', हमारे: 'hamare',
  आपका: 'aapka', आपकी: 'aapki', आपके: 'aapke', उनका: 'unka', इस: 'is', उस: 'us', इसे: 'ise', उसे: 'use',
  इसमें: 'isme', उसमें: 'usme', कर: 'kar', करो: 'karo', करना: 'karna', करें: 'karein', करते: 'karte', करता: 'karta',
  करती: 'karti', किया: 'kiya', रहा: 'raha', रही: 'rahi', रहे: 'rahe', गया: 'gaya', गई: 'gayi', गए: 'gaye', दिया: 'diya',
  लिया: 'liya', हुआ: 'hua', हुई: 'hui', हुए: 'hue', चलो: 'chalo', देखो: 'dekho', सकते: 'sakte', सकता: 'sakta',
  सकती: 'sakti', चाहिए: 'chahiye', नमस्ते: 'namaste', नमस्कार: 'namaskar', धन्यवाद: 'dhanyavaad', प्यार: 'pyaar',
  ज़िंदगी: 'zindagi', जिंदगी: 'zindagi', दुनिया: 'duniya', भारत: 'Bharat', हाँ: 'haan', हां: 'haan', ना: 'na',
  मत: 'mat', सच: 'sach', सही: 'sahi', पूरा: 'poora', पूरी: 'poori', वाह: 'waah', यार: 'yaar', भाई: 'bhai',
  लोग: 'log', लोगों: 'logon', जब: 'jab', तब: 'tab', फिर: 'phir', क्योंकि: 'kyunki', मुझे: 'mujhe', तुम्हें: 'tumhe',
  हमें: 'humein', उन्हें: 'unhe', इन्हें: 'inhe', वाक़ई: 'waqai', ज़रूर: 'zaroor', जरूर: 'zaroor', बस: 'bas',
  // English words Whisper writes in Devanagari.
  वीडियो: 'video', चैनल: 'channel', सब्सक्राइब: 'subscribe', लाइक: 'like', शेयर: 'share', कमेंट: 'comment',
  फॉलो: 'follow', रील: 'reel', रील्स: 'reels', ओके: 'ok', सॉरी: 'sorry', थैंक: 'thank', यू: 'you', प्लीज़: 'please',
  प्लीज: 'please', बिज़नेस: 'business', बिजनेस: 'business', मार्केटिंग: 'marketing', ब्रांड: 'brand', प्रोडक्ट: 'product',
  ऑफर: 'offer', सेल: 'sale', फ्री: 'free', लिंक: 'link', बायो: 'bio', पेज: 'page', फोन: 'phone', ऐप: 'app',
};

const isDev = (ch: string) => ch >= 'ऀ' && ch <= 'ॿ';

type Unit = { c?: string; v: string; nasal?: boolean; cluster?: boolean };

/** One Devanagari word → Roman. */
function word(w: string): string {
  if (COMMON[w]) return COMMON[w];
  const units: Unit[] = [];
  const chars = [...w];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (CONS[ch] !== undefined) {
      let c = CONS[ch];
      if (chars[i + 1] === NUKTA_SIGN) {
        c = NUKTA[ch] ?? c;
        i++;
      }
      const u: Unit = { c, v: 'a' };
      const next = chars[i + 1];
      if (next === VIRAMA) {
        u.v = '';
        i++;
      } else if (next && MATRAS[next] !== undefined) {
        u.v = MATRAS[next];
        i++;
      }
      const prev = units[units.length - 1];
      if (prev?.c && prev.v === '') u.cluster = true;
      units.push(u);
    } else if (VOWELS[ch] !== undefined) {
      units.push({ v: VOWELS[ch] });
    } else if (NASAL.has(ch)) {
      const prev = units[units.length - 1];
      if (prev) prev.nasal = true;
    } else if (ch === VISARGA) {
      units.push({ c: 'h', v: '' });
    } else if (DIGITS.includes(ch)) {
      units.push({ v: String(DIGITS.indexOf(ch)) });
    } else if (ch === '।' || ch === '॥') {
      units.push({ v: '.' });
    } else {
      units.push({ v: ch });
    }
  }
  // Schwa deletion: drop the silent "a" at the end, and in V-C-a-C-V ("karna", not "karana").
  const n = units.length;
  const hasVowel = (u?: Unit) => !!u && u.v !== '';
  for (let i = n - 1; i >= 1; i--) {
    const u = units[i];
    if (!u.c || u.v !== 'a' || u.nasal) continue;
    if (i === n - 1) {
      // Keep it after a conjunct ("mitra") and in two-letter words ("na", "ba"…? no: "jab", "sab").
      if (!u.cluster) u.v = '';
      continue;
    }
    const next = units[i + 1];
    if (hasVowel(units[i - 1]) && next?.c && hasVowel(next) && !u.cluster) u.v = '';
  }
  // Long words are typed with short vowels ("kedarnath", not "kedaarnaath"); short ones keep them ("baat", "aaj").
  const syllables = units.filter((u) => u.v !== '').length;
  let out = '';
  units.forEach((u, i) => {
    const last = i === n - 1;
    let v = u.v;
    if (syllables >= 3 && u.c && !last && v === 'aa') v = 'a';
    if (syllables >= 3 && u.c && !last && v === 'ee') v = 'i';
    // व between vowels sounds like w ("hawa", "jawab"); at the start v ("video").
    if (u.c === 'v' && i > 0 && units[i - 1].v !== '') u.c = 'w';
    // Casual spelling at the end of a word: aa → a, ee → i, oo → u.
    if (last && u.c) v = v === 'aa' ? 'a' : v === 'ee' ? 'i' : v === 'oo' ? 'u' : v;
    let c = u.c ?? '';
    // ज्ञ is said "gy".
    if (c === 'n' && units[i - 1]?.c === 'j' && units[i - 1].v === '') {
      out = out.slice(0, -1) + 'g';
      c = 'y';
    }
    out += c + v + (u.nasal ? 'n' : '');
  });
  return out;
}

/** Roman Hinglish for a line that may mix Devanagari and Latin. */
export function toHinglish(text: string): string {
  return text.replace(/[ऀ-ॿ‌‍]+/g, (w) => word(w.replace(/[‌‍]/g, '')));
}

export const hasDevanagari = (text: string) => [...text].some(isDev);

/** The Roman spellings of the common words (the spell checker accepts them). */
export const COMMON_ROMAN = [...new Set(Object.values(COMMON).map((w) => w.toLowerCase()))];
