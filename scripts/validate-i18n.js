#!/usr/bin/env node
// Compares every language file with en.json: same keys, same placeholders, and the plural forms the language needs.
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const LANGUAGES = ['en', 'ja', 'zh', 'es', 'pt', 'de', 'fr', 'ru', 'it', 'ko', 'ar'];
const LOCALE_DIRS = ['src/dashboard_frontend/src/locales', 'vscode-extension/src/webview/locales'];
const PLURAL = /_(zero|one|two|few|many|other)$/;

const pluralForms = (language) => new Intl.PluralRules(language).resolvedOptions().pluralCategories;

function flatten(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null ? flatten(value, `${prefix}${key}.`) : [[prefix + key, String(value)]],
  );
}

const placeholders = (text) => [...new Set([...text.matchAll(/{{\s*-?\s*([\w.]+)[^}]*}}/g)].map((match) => match[1]))].sort();

/** Returns one message per problem. */
export function compareLocale(language, english, translation) {
  const source = new Map(flatten(english));
  const target = new Map(flatten(translation));
  const problems = [];

  // The English text each key of this language must match. Plural keys follow the language, not English.
  const expected = new Map();
  for (const [key, text] of source) {
    const isPlural = PLURAL.test(key) && source.has(key.replace(PLURAL, '_other'));
    if (!isPlural) expected.set(key, text);
    else for (const form of pluralForms(language)) expected.set(key.replace(PLURAL, `_${form}`), source.get(key.replace(PLURAL, '_other')));
  }

  for (const [key, text] of expected) {
    const translated = target.get(key);
    if (translated === undefined) {
      problems.push(`missing key: ${key}`);
      continue;
    }
    const wanted = placeholders(text);
    const found = placeholders(translated);
    // "One document" may leave the number out. Forms that cover several numbers may not.
    const optional = /_(zero|one|two)$/.test(key) ? ['count'] : [];
    const lost = wanted.filter((name) => !found.includes(name) && !optional.includes(name));
    const unknown = found.filter((name) => !wanted.includes(name));
    if (lost.length) problems.push(`missing placeholder in ${key}: ${lost.join(', ')}`);
    if (unknown.length) problems.push(`unknown placeholder in ${key}: ${unknown.join(', ')}`);
  }
  for (const key of target.keys()) if (!expected.has(key)) problems.push(`extra key: ${key}`);
  return problems;
}

export function validateDirectory(directory) {
  const read = (language) => JSON.parse(readFileSync(path.join(directory, `${language}.json`), 'utf8'));
  const english = read('en');
  return LANGUAGES.flatMap((language) => {
    try {
      return compareLocale(language, english, read(language)).map((problem) => `${language}.json: ${problem}`);
    } catch (error) {
      return [`${language}.json: ${error.message}`];
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  let failed = false;
  for (const directory of LOCALE_DIRS) {
    // The Docker build only gets the server and the dashboard
    if (directory.startsWith('vscode-extension/') && !existsSync(path.join(root, 'vscode-extension'))) continue;
    const problems = validateDirectory(path.join(root, directory));
    console.log(`${directory}: ${problems.length ? `${problems.length} problems` : `${LANGUAGES.length} languages complete`}`);
    for (const problem of problems) console.error(`  ${problem}`);
    failed ||= problems.length > 0;
  }
  if (failed) process.exit(1);
}
