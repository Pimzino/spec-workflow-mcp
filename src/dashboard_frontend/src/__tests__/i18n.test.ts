import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript build script
import { compareLocale } from '../../../../scripts/validate-i18n.js';
import { LANGUAGES, LANGUAGE_WORDS } from '../i18n';
import en from '../locales/en.json';

describe('validate-i18n', () => {
  it('reports missing and extra keys', () => {
    expect(compareLocale('de', { a: { b: 'x' } }, { a: { c: 'y' } })).toEqual(['missing key: a.b', 'extra key: a.c']);
  });
  it('reports lost and unknown placeholders', () => {
    expect(compareLocale('de', { a: 'Hi {{name}}' }, { a: 'Hallo {{ nme }}' })).toEqual([
      'missing placeholder in a: name',
      'unknown placeholder in a: nme',
    ]);
  });
  it('asks for the plural forms of each language', () => {
    const english = { n_one: '{{count}} file', n_other: '{{count}} files' };
    expect(compareLocale('ja', english, { n_other: '{{count}}' })).toEqual([]);
    expect(compareLocale('ja', english, { n_one: '{{count}}', n_other: '{{count}}' })).toEqual(['extra key: n_one']);
    expect(compareLocale('ru', english, { n_one: '{{count}}', n_other: '{{count}}' })).toEqual(['missing key: n_few', 'missing key: n_many']);
  });
});

describe('languages', () => {
  it('knows the word for "language" in each of them', () => {
    for (const code of Object.keys(LANGUAGES)) {
      const texts = JSON.parse(readFileSync(join(import.meta.dirname, `../locales/${code}.json`), 'utf8')) as typeof en;
      expect(LANGUAGE_WORDS.split(' '), code).toContain(texts.prefs.language);
    }
  });
});

describe('texts of the dashboard', () => {
  const root = join(import.meta.dirname, '..');
  const code = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('__tests__'))
    .map((file) => readFileSync(join(root, file), 'utf8'))
    .join('\n');
  const flatten = (object: object, prefix = ''): string[] =>
    Object.entries(object).flatMap(([key, value]) => (typeof value === 'string' ? [prefix + key] : flatten(value as object, `${prefix}${key}.`)));
  const keys = [...new Set(flatten(en).map((key) => key.replace(/_(?:one|other)$/, '')))];

  it('has English text for every key in the code', () => {
    const used = [...code.matchAll(/\bt\(\s*'([\w.-]+)'/g)].map((match) => match[1]!);
    expect([...new Set(used)].filter((key) => !keys.includes(key))).toEqual([]);
  });

  it('has no text that nothing shows', () => {
    const quoted = new Set([...code.matchAll(/['"]([\w-]+(?:\.[\w-]+)+)['"]/g)].map((match) => match[1]!));
    // `status.${id}` can stand for any key with that shape
    const patterns = [...code.matchAll(/`([\w-]+\.[^`\s]*\$\{[^`]*)`/g)].map((match) => {
      const parts = match[1]!.split(/\$\{[^}]*\}/).map((part) => part.replaceAll('.', '\\.'));
      return new RegExp(`^${parts.join('[\\w-]+')}$`);
    });
    expect(keys.filter((key) => !quoted.has(key) && !patterns.some((pattern) => pattern.test(key)))).toEqual([]);
  });
});
