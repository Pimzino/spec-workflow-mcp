// Last step of `npm run build`. Writes dist/licenses.md with the licence of every package inside the built files.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

// Each of them can be part of a GPL-3.0 program. Check that before you add one. OFL-1.1 is for fonts only.
const ALLOWED = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'BlueOak-1.0.0', '0BSD', 'OFL-1.1'];

/** Vite only lists JavaScript. */
const STYLES = ['@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono', 'tailwindcss'];

/** Packages that name their licence and have no text of it. */
const TEXTS = {
  // http://jsumners.mit-license.org
  'abstract-logging': `The MIT License (MIT)

Copyright © James Sumners

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
};

const lists = ['dist/licenses.json', 'dist/dashboard/public/licenses.json'];
const packages = [
  ...lists.flatMap((list) => JSON.parse(readFileSync(list, 'utf8'))),
  ...STYLES.map((name) => {
    const { version, license } = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'));
    return { name, version, identifier: license, text: readFileSync(`node_modules/${name}/LICENSE`, 'utf8') };
  }),
];
const sections = new Map();
for (const { name, version, identifier, text = TEXTS[name] } of packages) {
  assert(ALLOWED.includes(identifier), `${name} has the licence ${identifier}, which nobody has checked. See scripts/licenses.mjs`);
  assert(text, `${name} has no licence text. Add it to scripts/licenses.mjs`);
  sections.set(`${name} ${version}`, `## ${name} ${version} (${identifier})\n\n${text.trim()}\n`);
}
writeFileSync('dist/licenses.md', `# Licences of the packages inside Spec Workflow\n\n${[...sections.keys()].sort().map((key) => sections.get(key)).join('\n')}`);
for (const list of lists) rmSync(list);
console.log(`✓ Licences of ${sections.size} packages`);
