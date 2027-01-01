// Last step of `npm run build`. Writes dist/licenses.md with the licence of every package inside the built files.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { dirname, join, resolve } from 'node:path';

// Each of them can be part of a GPL-3.0 program. Check that before you add one. OFL-1.1 is for fonts only.
const ALLOWED = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'BlueOak-1.0.0', '0BSD', 'OFL-1.1'];

/** Vite only lists JavaScript. */
const STYLES = ['@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono', 'tailwindcss'];

/** MIT packages that are installed without their licence text, or are inside another package and not installed. */
const TEXTS = { 'abstract-logging': 'http://jsumners.mit-license.org', 'content-type': 'https://github.com/jshttp/content-type/blob/v1.0.5/LICENSE' };

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** @param {string} from A file that uses the package */
function readInstalled(name, from) {
  const path = findPackageJSON(name, from);
  const { version, license } = read(path);
  const file = readdirSync(dirname(path)).find((entry) => /^licen[cs]e/i.test(entry));
  assert(file, `${name} has no licence text`);
  return { name, version, identifier: license, text: readFileSync(join(dirname(path), file), 'utf8') };
}

const sections = new Map();
function add({ name, version, identifier, text }) {
  assert(ALLOWED.includes(identifier), `${name} has the licence ${identifier}, which nobody has checked. See scripts/licenses.mjs`);
  assert(text, `${name} has no licence text. See scripts/licenses.mjs`);
  sections.set(name + version, `## ${[name, version].join(' ').trim()} (${identifier})\n\n${text.trim()}\n`);
}

for (const name of STYLES) add(readInstalled(name, resolve('package.json')));
for (const name of Object.keys(TEXTS)) add({ name, version: '', identifier: 'MIT', text: readFileSync(`scripts/licenses/${name}.txt`, 'utf8') });
for (const folder of ['dist', 'dist/dashboard/public']) {
  const listed = read(`${folder}/licenses.json`);
  const known = (name) => name in TEXTS || listed.some((entry) => entry.name === name);
  listed.filter(({ name }) => !(name in TEXTS)).forEach(add);
  for (const [name, from] of Object.entries(read(`${folder}/nested.json`))) if (!known(name)) add(readInstalled(name, from));
  for (const list of ['licenses', 'nested']) rmSync(`${folder}/${list}.json`);
}
writeFileSync('dist/licenses.md', `# Licences of the packages inside Spec Workflow\n\n${[...sections.keys()].sort().map((key) => sections.get(key)).join('\n')}`);
console.log(`✓ Licences of ${sections.size} packages`);
