import { useTranslation } from 'react-i18next';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

export function relativeTime(iso: string, lang: string, now = Date.now(), style: 'long' | 'short' = 'long'): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style });
  if (Math.abs(seconds) >= 30 * 86_400) return new Date(iso).toLocaleDateString(lang, { dateStyle: 'medium' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.trunc(seconds / size), unit);
  }
  return format.format(0, 'second');
}

export function absoluteTime(iso: string, lang: string): string {
  return new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
}

/** How long something has been waiting, such as "3 days". */
export function duration(iso: string, lang: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  const [unit, size] = UNITS.find(([, s]) => seconds >= s) ?? ['minute', 60];
  return new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(Math.floor(seconds / size));
}

export function useTime() {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return {
    relative: (iso: string) => relativeTime(iso, lang),
    absolute: (iso: string) => absoluteTime(iso, lang),
    date: (iso: string) => new Date(iso).toLocaleDateString(lang, { dateStyle: 'medium' }),
    duration: (iso: string) => duration(iso, lang),
  };
}
