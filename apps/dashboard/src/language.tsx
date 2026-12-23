/** The selected dashboard language, shared by every page through React context. */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { type Lang, type Translate, translator } from './i18n';

const STORAGE_KEY = 'nalam.dashboard.lang';

type LanguageState = { lang: Lang; t: Translate; setLang: (lang: Lang) => void };

const LanguageContext = createContext<LanguageState>({
  lang: 'en',
  t: translator('en'),
  setLang: () => undefined,
});

function savedLang(): Lang {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === 'ta' ? 'ta' : 'en';
  } catch {
    // Storage can be blocked (private mode); English is the default.
    return 'en';
  }
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>(savedLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Not remembered across visits when storage is blocked; the choice still applies now.
    }
  }, [lang]);
  const value = useMemo(() => ({ lang, t: translator(lang), setLang }), [lang]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageState {
  return useContext(LanguageContext);
}
