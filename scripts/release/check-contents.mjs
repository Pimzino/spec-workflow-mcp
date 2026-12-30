#!/usr/bin/env node
// Usage: node check-contents.mjs <file.tgz|file.vsix>   (run from the repository root)
// Fails if a package holds a file that is not on the allow list, or something that looks like a secret.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const COMPILED = /^package\/dist\/((?:(?:core|dashboard|prompts|tools)\/(?:(?!(?:__tests__|public)\/)[\w-]+\/)*)?[\w.-]+?)(?:\.d\.ts|\.js)(?:\.map)?$/;

const RULES = {
  tgz: {
    allowed: [
      /^package\/(package\.json|LICENSE|CHANGELOG\.md|README(\.[a-z]{2})?\.md)$/,
      /^package\/dist\/markdown\/(?:[\w-]+\/)*[\w-]+\.md$/,
      /^package\/dist\/locales\/[\w-]+\.json$/,
      /^package\/dist\/dashboard\/public\/(index\.html|theme\.js|[\w-]+\.(svg|png|ico|webmanifest))$/,
      /^package\/dist\/dashboard\/public\/assets\/[\w.-]+\.(js|css|woff2?|ttf|svg|png|webp|wav|mp3)$/,
    ],
    required: ['package/package.json', 'package/LICENSE', 'package/dist/index.js', 'package/dist/dashboard/public/index.html'],
    manifest: 'package/package.json',
  },
  vsix: {
    allowed: [
      /^(extension\.vsixmanifest|\[Content_Types\]\.xml)$/,
      /^extension\/(package(\.nls(\.[a-z-]+)?)?\.json|LICENSE\.txt|readme\.md|changelog\.md|icon\.png)$/i,
      /^extension\/dist\/extension\.js$/,
      /^extension\/icons\/[\w-]+\.svg$/,
      /^extension\/webview-assets\/sounds\/[\w-]+\.wav$/,
      /^extension\/webview-dist\/[\w-]+\.(html|js|css)$/,
      /^extension\/webview-dist\/locales\/[\w-]+\.json$/,
      /^extension\/webview-dist\/sounds\/[\w-]+\.wav$/,
      /^extension\/webview-dist\/assets\/[\w./-]+\.(js|css|woff2|svg|png)$/,
    ],
    required: ['extension/package.json', 'extension/dist/extension.js', 'extension/webview-dist/main.js'],
    manifest: 'extension/package.json',
  },
};

const SECRETS = [
  /\bnpm_[A-Za-z0-9]{36}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bsk-(ant|proj)-[A-Za-z0-9_-]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{20,}/,
  /\bAIza[A-Za-z0-9_-]{35}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{20}/,
];

/** @param {Map<string, Buffer>} files */
export function findProblems(kind, files, sourceExists) {
  const rules = RULES[kind];
  const problems = rules.required.filter((name) => !files.has(name)).map((name) => `missing: ${name}`);
  for (const [name, content] of files) {
    const compiled = kind === 'tgz' ? name.match(COMPILED) : null;
    if (compiled ? !sourceExists(`src/${compiled[1]}.ts`) : !rules.allowed.some((rule) => rule.test(name))) {
      problems.push(`not allowed: ${name}`);
    }
    if (SECRETS.some((secret) => secret.test(content.toString('latin1')))) problems.push(`possible secret: ${name}`);
  }
  if (kind === 'tgz' && files.has(rules.manifest)) {
    const { scripts = {} } = JSON.parse(files.get(rules.manifest).toString());
    for (const hook of ['preinstall', 'install', 'postinstall']) {
      if (scripts[hook]) problems.push(`install script: ${hook}`);
    }
  }
  return problems;
}

export function readArchive(archive) {
  const dir = mkdtempSync(join(tmpdir(), 'check-contents-'));
  try {
    if (archive.endsWith('.tgz')) execFileSync('tar', ['-xzf', archive, '-C', dir]);
    else execFileSync('python3', ['-I', '-m', 'zipfile', '-e', archive, dir]);
    const files = new Map();
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      const path = join(entry.parentPath, entry.name);
      const name = relative(dir, path).split(sep).join('/');
      if (!entry.isFile()) throw new Error(`Not a regular file: ${name}`);
      files.set(name, readFileSync(path));
    }
    return files;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const archive = resolve(process.argv[2]);
  const files = readArchive(archive);
  const problems = findProblems(archive.endsWith('.tgz') ? 'tgz' : 'vsix', files, existsSync);
  if (problems.length > 0) {
    console.error(`${archive} failed the content check:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`${files.size} files checked, no problems`);
}
