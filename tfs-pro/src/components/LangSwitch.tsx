import { useEffect, useState } from 'react';
import { getLang, Lang, setLang } from '../i18n';

/** Hinglish / English switch for the whole app (saved on this computer). */
export function LangSwitch() {
  const [lang, set] = useState<Lang>(getLang);
  useEffect(() => {
    const on = (e: Event) => set((e as CustomEvent<Lang>).detail);
    window.addEventListener('tfs-lang', on);
    return () => window.removeEventListener('tfs-lang', on);
  }, []);
  return (
    <div className="seg" role="group" aria-label="Language" data-no-i18n title="Language / Bhasha">
      <button aria-pressed={lang === 'hi'} onClick={() => setLang('hi')}>Hinglish</button>
      <button aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
    </div>
  );
}
