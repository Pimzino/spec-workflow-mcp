import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';

export const LANGUAGES = {
  en: 'English',
  ar: 'العربية',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  pt: 'Português',
  ru: 'Русский',
  zh: '中文',
} as const;

/** The word for "language" in all of them, for people who cannot read the current one. */
export const LANGUAGE_WORDS = 'Language اللغة Sprache Idioma Langue Lingua 言語 언어 Язык 语言';

const loaders = import.meta.glob<{ default: object }>('./locales/*.json');

async function load(language: string) {
  const loader = loaders[`./locales/${language}.json`];
  if (!loader || i18n.hasResourceBundle(language, 'translation')) return;
  i18n.addResourceBundle(language, 'translation', (await loader()).default);
}

/** English ships with the app as the fallback. Every other language is its own small download. */
export async function initI18n() {
  i18n.on('languageChanged', (language) => {
    document.documentElement.lang = language;
    document.documentElement.dir = i18n.dir(language);
  });
  await i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: { en: { translation: en } },
      partialBundledLanguages: true,
      supportedLngs: Object.keys(LANGUAGES),
      nonExplicitSupportedLngs: true,
      load: 'languageOnly',
      fallbackLng: 'en',
      detection: { order: ['localStorage', 'navigator'], lookupLocalStorage: 'preferred-language', caches: ['localStorage'] },
      interpolation: { escapeValue: false }, // React escapes
      react: { useSuspense: false },
    });
  await setLanguage(i18n.language.split(/[-_]/)[0] ?? 'en');
}

export async function setLanguage(language: string) {
  await load(language).catch((error) => console.error('Could not load the language file', error));
  await i18n.changeLanguage(language);
}
