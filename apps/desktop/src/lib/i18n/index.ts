import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import id from './locales/id.json';

export const SUPPORTED_LANGUAGES = ['en', 'id'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

export function detectLanguage(locale: string | undefined): Language {
  return locale?.toLowerCase().startsWith('id') ? 'id' : 'en';
}

const initialLanguage = detectLanguage(
  typeof navigator === 'undefined' ? undefined : navigator.language,
);

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, id: { translation: id } },
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});

// A screen reader picks its voice from `lang`, so it follows the language shown.
function syncDocumentLanguage(language: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = detectLanguage(language);
}
syncDocumentLanguage(initialLanguage);
i18n.on('languageChanged', syncDocumentLanguage);

export default i18n;
