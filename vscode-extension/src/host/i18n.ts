import i18next, { type i18n } from 'i18next';
import * as shared from '../locales/dashboard';
import * as own from '../locales/own';
import type { Texts, ToWebview } from '../shared/protocol';

export const LANGUAGES = Object.keys(own) as (keyof typeof own)[];

/** `auto` follows VS Code. A region such as `pt-br` or `zh-cn` uses the language it belongs to. */
export function chooseLanguage(setting: string, editorLanguage: string): string {
  const wanted = (setting === 'auto' ? editorLanguage : setting).toLowerCase().split('-')[0]!;
  return LANGUAGES.find((language) => language === wanted) ?? 'en';
}

/** Texts of the extension first, then those of the dashboard, so both use the same words. */
export function createTexts(language: string): i18n {
  const texts = i18next.createInstance();
  void texts.init({
    lng: language,
    fallbackLng: 'en',
    initAsync: false,
    ns: ['extension', 'dashboard'],
    defaultNS: 'extension',
    fallbackNS: 'dashboard',
    interpolation: { escapeValue: false },
    resources: Object.fromEntries(LANGUAGES.map((code) => [code, { extension: own[code], dashboard: shared[code] }])),
  });
  return texts;
}

export function textsFor(language: string): Extract<ToWebview, { type: 'language' }> {
  const code = language as keyof typeof own;
  return { type: 'language', language, texts: own[code] as Texts, shared: shared[code] as Texts, english: own.en as Texts, sharedEnglish: shared.en as Texts };
}
