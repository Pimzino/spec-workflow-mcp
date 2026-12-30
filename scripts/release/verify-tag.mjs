#!/usr/bin/env node
// Usage: node verify-tag.mjs <tag> <package-dir> <notes-file>
// Checks that a release tag matches package.json, the commit is on main and the changelog has an entry.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

const PREFIXES = { '.': 'v', 'vscode-extension': 'extension-v' };

export function checkTag(tag, dir, version) {
  const prefix = PREFIXES[normalize(dir)];
  if (!prefix) throw new Error(`Unknown package folder: ${dir}`);
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Invalid version: ${version}`);
  if (tag !== prefix + version) {
    throw new Error(`Tag ${tag} does not match package.json. Expected ${prefix}${version}`);
  }
  const prerelease = version.includes('-');
  if (prerelease && prefix !== 'v') throw new Error('Extension versions cannot have a prerelease suffix');
  return { version, prerelease };
}

export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const section = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  if (start === -1 || !section) throw new Error(`CHANGELOG.md has no entry for ${version}`);
  return section;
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
  assertOnMain(process.cwd());
  writeFileSync(notesFile, changelogSection(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), version) + '\n');
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nprerelease=${result.prerelease}\n`);
  }
  console.log(`${tag} is ready to release`);
}
