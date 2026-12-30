import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript build script
import { compareLocale } from '../../../../scripts/validate-i18n.js';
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

it('has English text for every key the new pages use', () => {
  const root = join(import.meta.dirname, '..');
  const has = (key: string) => key.split('.').reduce<unknown>((o, part) => (o as Record<string, unknown> | undefined)?.[part], en) !== undefined;
  const missing = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/^(modules|__tests__)/.test(file))
    .flatMap((file) => [...readFileSync(join(root, file), 'utf8').matchAll(/\bt\('([\w.-]+)'/g)].map((match) => match[1]!))
    .filter((key) => !has(key) && !has(`${key}_other`));
  expect(missing).toEqual([]);
});
