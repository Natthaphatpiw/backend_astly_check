import { createContext, use, useState, type ReactNode } from 'react';

import type { Language } from '@astly/shared';

import { readSettings, writeSettings } from '../storage/settings';
import { STRINGS, type StringKey } from './strings';

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
};

const LanguageContext = createContext<LanguageContextValue>({ language: 'th', setLanguage: () => {} });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => readSettings().language);
  const setLanguage = (next: Language) => {
    setLanguageState(next);
    writeSettings({ ...readSettings(), language: next });
  };
  return <LanguageContext value={{ language, setLanguage }}>{children}</LanguageContext>;
}

export function useLanguage(): LanguageContextValue {
  return use(LanguageContext);
}

/** Translate an app string; `{name}` placeholders are filled from `values`. */
export function useT() {
  const { language } = useLanguage();
  return (key: StringKey, values?: Record<string, string | number>) => {
    let text: string = STRINGS[key][language];
    if (values) {
      for (const [name, value] of Object.entries(values)) text = text.replaceAll(`{${name}}`, String(value));
    }
    return text;
  };
}
