// Run with `npm run test:release` after `npm run build`. The content tests use a real `npm pack`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findProblems } from './check-contents.mjs';
import { assertOnMain, changelogSection, checkTag } from './verify-tag.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const checker = join(repo, 'scripts/release/check-contents.mjs');
const temp = mkdtempSync(join(tmpdir(), 'release-test-'));
const unpacked = join(temp, 'unpacked');
let tarball;

before(() => {
  assert.ok(existsSync(join(repo, 'dist/index.js')), 'Run `npm run build` first');
  const [{ filename }] = JSON.parse(
    execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', temp], { cwd: repo, encoding: 'utf8' }),
  );
  tarball = join(temp, filename);
  mkdirSync(unpacked);
  execFileSync('tar', ['-xzf', tarball, '-C', unpacked]);
});
after(() => rmSync(temp, { recursive: true, force: true }));

function checkModified(name, change) {
  const dir = join(temp, name);
  cpSync(unpacked, dir, { recursive: true });
  change(join(dir, 'package'));
  const file = join(temp, `${name}.tgz`);
  execFileSync('tar', ['-czf', file, '-C', dir, 'package']);
  return spawnSync('node', [checker, file], { cwd: repo, encoding: 'utf8' });
}

test('a matching tag passes', () => {
  assert.deepEqual(checkTag('v2027.1.3', '.', '2027.1.3'), { version: '2027.1.3', prerelease: false });
  assert.deepEqual(checkTag('v2027.1.3-beta.1', '.', '2027.1.3-beta.1'), { version: '2027.1.3-beta.1', prerelease: true });
  assert.equal(checkTag('extension-v2027.1.3', 'vscode-extension', '2027.1.3').version, '2027.1.3');
});

test('a wrong tag fails', () => {
  assert.throws(() => checkTag('v2027.1.4', '.', '2027.1.3'), /does not match/);
  assert.throws(() => checkTag('v2027.1.3', 'vscode-extension', '2027.1.3'), /does not match/);
  assert.throws(() => checkTag('extension-v2027.1.3-beta.1', 'vscode-extension', '2027.1.3-beta.1'), /prerelease/);
});

test('a commit outside main fails', () => {
  const dir = join(temp, 'git');
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir });
  mkdirSync(dir);
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'one');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.doesNotThrow(() => assertOnMain(dir));
  git('commit', '-q', '--allow-empty', '-m', 'two');
  assert.throws(() => assertOnMain(dir), /not on main/);
});

test('release notes come from the matching changelog entry', () => {
  const changelog = '# Changelog\n\n## [2027.2.0] - 2027-02-02\n\n### Fixed\n- B\n\n## [2027.1.1] - 2027-01-01\n- A\n';
  assert.equal(changelogSection(changelog, '2027.2.0'), '### Fixed\n- B');
  assert.equal(changelogSection(changelog, '2027.1.1'), '- A');
  assert.throws(() => changelogSection(changelog, '2027.3.0'), /no entry/);
});

test('the real package passes', () => {
  const result = spawnSync('node', [checker, tarball], { cwd: repo, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('stray files fail', () => {
  const stray = ['.env', 'dist/notes.txt', 'dist/index.js.map', 'dist/core/leftover.js'];
  const result = checkModified('stray', (dir) => {
    for (const name of stray) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), '');
    }
  });
  assert.equal(result.status, 1);
  for (const name of stray) assert.ok(result.stderr.includes(`not allowed: package/${name}`), name);
});

test('secrets, install scripts and dependencies fail', () => {
  const result = checkModified('secret', (dir) => {
    appendFileSync(join(dir, 'dist/index.js'), `\n// npm_${'a'.repeat(36)}\n`);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    manifest.scripts.postinstall = 'node evil.js';
    manifest.dependencies = { fastify: '^5.0.0' };
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /possible secret: package\/dist\/index\.js/);
  assert.match(result.stderr, /install script: postinstall/);
  assert.match(result.stderr, /belongs in devDependencies: fastify/);
});

test('missing files fail', () => {
  const result = checkModified('missing', (dir) => rmSync(join(dir, 'dist/index.js')));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing: package\/dist\/index\.js/);
});

test('extension packages use their own allow list', () => {
  const files = new Map(
    ['extension.vsixmanifest', 'extension/package.json', 'extension/dist/extension.js', 'extension/dist/webview/main.js', 'extension/dist/webview/main.css'].map(
      (name) => [name, Buffer.from('{}')],
    ),
  );
  assert.deepEqual(findProblems('vsix', files), []);
  files.set('extension/src/extension.ts', Buffer.from(''));
  assert.deepEqual(findProblems('vsix', files), ['not allowed: extension/src/extension.ts']);
});

// Runs the checksum command from the workflows, so this fails if somebody removes or weakens it.
for (const workflow of ['release-npm.yml', 'release-extension.yml']) {
  test(`${workflow} rejects a tampered artifact before every use`, () => {
    const source = readFileSync(join(repo, '.github/workflows', workflow), 'utf8');
    const commands = [...source.matchAll(/- name: Verify checksum\n\s+run: (.+)/g)].map((match) => match[1]);
    assert.equal(commands.length, source.match(/actions\/download-artifact@/g).length);
    const file = join(temp, 'artifact.tgz');
    for (const command of commands) {
      cpSync(tarball, file);
      const SHA256 = execFileSync('sha256sum', [file], { encoding: 'utf8' }).split(' ')[0];
      const run = () => spawnSync('bash', ['-e', '-c', command], { env: { ...process.env, FILE: file, SHA256 } }).status;
      assert.equal(run(), 0);
      appendFileSync(file, 'x');
      assert.notEqual(run(), 0);
    }
  });
}
