#!/usr/bin/env node
// Usage: node verify-tag.mjs <tag> <package-dir> <notes-file>
// Checks the version (CONTRIBUTING.md#versions), and that the tag matches package.json and is higher than the last
// GitHub Release, the commit is on main and the changelog has an entry.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

const PREFIXES = { '.': 'v', 'vscode-extension': 'extension-v' };

export function checkTag(tag, dir, version) {
  const prefix = PREFIXES[normalize(dir)];
  if (!prefix) throw new Error(`Unknown package folder: ${dir}`);
  if (!/^20\d\d\.([1-9]|1[0-2])\.(0|[1-9]\d*)(-beta\.(0|[1-9]\d*))?$/.test(version)) {
    throw new Error(`Invalid version: ${version}. Expected YEAR.MONTH.NUMBER, such as 2027.1.0 or 2027.1.0-beta.0`);
  }
  if (tag !== prefix + version) {
    throw new Error(`Tag ${tag} does not match package.json. Expected ${prefix}${version}`);
  }
  const prerelease = version.includes('-');
  if (prerelease && prefix !== 'v') throw new Error('Extension versions cannot have a prerelease suffix');
  return { version, prerelease };
}

export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const [year, month] = version.split('.');
  // A beta can come before the month of its release
  const heading = `## [${version}] - ${version.includes('-') ? '' : `${year}-${month.padStart(2, '0')}-`}`;
  const start = lines.findIndex((line) => line.startsWith(heading));
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const section = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  if (start === -1 || !section) throw new Error(`CHANGELOG.md has no entry that starts with "${heading}"`);
  return section;
}

/** A release may be lower than a beta of a later one. Refused tags do not count, because nobody can delete them. */
export function assertHigher(tag, version, cwd) {
  const list = ['release', 'list', '--exclude-drafts', '--limit', '1000', '--json', 'tagName', '--jq', '.[].tagName'];
  const released = execFileSync('gh', list, { cwd, encoding: 'utf8' })
    .split('\n')
    .filter((name) => version.includes('-') || !name.includes('-beta'));
  const args = ['-c', 'versionsort.suffix=-beta', 'tag', '--sort=-version:refname', '--list', `${tag.slice(0, -version.length)}*`];
  const tags = execFileSync('git', args, { cwd, encoding: 'utf8' }).split('\n');
  const highest = tags.find((name) => name === tag || released.includes(name));
  if (highest !== tag) throw new Error(`${tag} is not higher than the release ${highest}`);
}

export function assertOnMain(cwd) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'], { cwd, stdio: 'pipe' });
  } catch {
    throw new Error('The tagged commit is not on main');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag, dir, notesFile] = process.argv.slice(2);
  const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const result = checkTag(tag, dir, version);
  assertHigher(tag, version, process.cwd());
  assertOnMain(process.cwd());
  writeFileSync(notesFile, changelogSection(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), version) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nprerelease=${result.prerelease}\n`);
  }
  console.log(`${tag} is ready to release`);
}
