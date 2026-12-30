#!/usr/bin/env node
// Checks that relative links and anchors in the Markdown files of this repository lead somewhere.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The text without code and comments, because a link in there is an example. */
const withoutCode = text => text
  .replace(/^( *)(```+|~~~+)[^\n]*\n[\s\S]*?^ *\2 *$/gm, '')
  .replace(/<!--[\s\S]*?-->/g, '');

/** The anchors GitHub creates for the headings of a file. */
function findAnchors(markdown) {
  const text = withoutCode(markdown);
  const seen = new Map();
  const anchors = new Set([...text.matchAll(/<[a-z][^>]*\s(?:id|name)="([^"]+)"/g)].map(match => match[1]));
  for (const [, heading] of text.matchAll(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const slug = heading
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replace(/ /g, '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count ? `${slug}-${count}` : slug);
  }
  return anchors;
}

function findLinks(markdown) {
  const text = withoutCode(markdown).replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, code => (code.includes('\n\n') ? code : ''));
  return [
    ...text.matchAll(/\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^)]*)?\)/g),
    ...text.matchAll(/^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm),
    ...text.matchAll(/<[a-z][^>]*\s(?:href|src|srcset)="([^"]+)"/g)
  ].map(match => match[1]);
}

/** npmjs.com needs full addresses for pictures. They still have to exist here. */
const OWN_FILES = 'https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/';

/** Returns one message per broken link. */
function checkFiles(root, files) {
  const anchors = new Map();
  const problems = [];
  for (const file of files) {
    for (const link of findLinks(readFileSync(join(root, file), 'utf8'))) {
      const isOwn = link.startsWith(OWN_FILES);
      if (!isOwn && /^([a-z][a-z\d+.-]*:|\/\/)/i.test(link)) continue;
      let path, anchor;
      try {
        [path, anchor] = (isOwn ? link.slice(OWN_FILES.length) : link).split('#').map(decodeURIComponent);
      } catch {
        problems.push(`${file}: ${link} has a broken % code`);
        continue;
      }
      const target = path ? resolve(root, isOwn ? '' : dirname(file), path) : resolve(root, file);
      if (relative(root, target).startsWith(`..${sep}`) || !existsSync(target)) {
        problems.push(`${file}: ${link} does not exist`);
      } else if (anchor && target.endsWith('.md') && statSync(target).isFile()) {
        if (!anchors.has(target)) anchors.set(target, findAnchors(readFileSync(target, 'utf8')));
        if (!anchors.get(target).has(anchor)) problems.push(`${file}: ${link} has no such heading`);
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  // Files that are new but not committed yet count too
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(file => file && existsSync(join(root, file)))
    .map(file => posix.normalize(file));
  const problems = checkFiles(root, files);
  for (const problem of problems) console.error(problem);
  console.log(`${files.length} Markdown files, ${problems.length} broken links`);
  if (problems.length) process.exitCode = 1;
}
