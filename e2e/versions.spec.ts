import { execFileSync, spawnSync } from 'node:child_process';
import { appendFile, cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';
import { call, setPassword } from './helpers/login';
import { DIST } from './helpers/program';

const repo = join(import.meta.dirname, '..');
const breaking = (version: string) => `### Breaking changes\n- What ${version} breaks.`;

/** A copy of the built package in a Git repository of its own, where the release check runs as in the release workflows. */
class Package {
  private constructor(readonly root: string) {}

  static async create(): Promise<Package> {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'specwf-versions-')));
    await cp(DIST, join(root, 'dist'), { recursive: true });
    const made = new Package(root);
    made.git('init', '-q');
    // Answers with the GitHub Releases
    await mkdir(join(root, 'bin'));
    await writeFile(join(root, 'bin/gh'), '#!/bin/sh\ncat releases.txt\n', { mode: 0o755 });
    return made;
  }

  git(...args: string[]): void {
    const settings = ['user.name=test', 'user.email=test@example.com', 'commit.gpgsign=false', 'tag.gpgsign=false'].flatMap((setting) => ['-c', setting]);
    execFileSync('git', [...settings, ...args], { cwd: this.root });
  }

  async commit(version: string, date: string): Promise<void> {
    await writeFile(join(this.root, 'package.json'), JSON.stringify({ type: 'module', version }));
    await writeFile(join(this.root, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - ${date}\n\n${breaking(version)}\n`);
    this.git('add', 'package.json', 'CHANGELOG.md');
    this.git('commit', '-q', '-m', version);
    this.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  }

  /** What the release check says about a tag. A refused one stays, as on GitHub. */
  async release(version: string, date: string, tag = `v${version}`): Promise<string> {
    await this.commit(version, date);
    this.git('tag', tag);
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(repo, 'scripts/release/verify-tag.mjs'), tag, '.', 'notes.md'], {
      cwd: this.root,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${join(this.root, 'bin')}${delimiter}${process.env.PATH}` },
    });
    if (status !== 0) return stderr.match(/^Error: (.*)/m)![1];
    await appendFile(join(this.root, 'releases.txt'), `${tag}\n`);
    return stdout.trim();
  }
}

let app: Package;
test.beforeEach(async () => {
  app = await Package.create();
  await app.commit('3.3.0', '2026-12-31');
  app.git('tag', 'v3.3.0');
  await writeFile(join(app.root, 'releases.txt'), 'v3.3.0\n');
});
test.afterEach(() => rm(app.root, { recursive: true, force: true }));

test('a release passes the check, and the dashboard of the version before offers it', async ({ page }, testInfo) => {
  let running = '3.3.0';
  for (const [next, date] of [['2027.1.0', '2027-01-04'], ['2027.2.0', '2027-02-01'], ['2027.10.0', '2027-10-01']]) {
    const dashboard = await Dashboard.create({ NPM_LATEST: next, NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'helpers/fake-npm.mjs'))}` }, [], join(app.root, 'dist/index.js'));
    try {
      await dashboard.write('shop', 'specs/cart/requirements.md', '# Cart');
      await dashboard.start();
      await dashboard.addProject('shop');
      await page.goto(`${dashboard.url}/settings/about`);
      await expect(page.getByRole('link', { name: `${running} ${next} available` })).toBeVisible();
      await testInfo.attach(`${running} offers ${next}`, { body: await page.screenshot(), contentType: 'image/png' });

      await dashboard.stop();
      expect(await app.release(next, date)).toBe(`v${next} is ready to release`);
      expect(await readFile(join(app.root, 'notes.md'), 'utf8')).toBe(`${breaking(next)}\n`);

      await dashboard.start();
      await page.reload();
      await expect(page.getByRole('link', { name: `${next} Up to date` })).toBeVisible();
      await expect(page.getByText(`What ${next} breaks.`)).toBeVisible();
    } finally {
      await dashboard.dispose();
    }
    running = next;
  }
});

test('the login can be turned on after an update has replaced the files of a running dashboard', async () => {
  const dashboard = await Dashboard.create({}, [], join(app.root, 'dist/index.js'));
  try {
    await dashboard.start();
    // npx puts a new version into the folder of the old one, and its files have other names
    for (const name of await readdir(join(app.root, 'dist'))) if (name.endsWith('.js')) await rm(join(app.root, 'dist', name));
    const reply = await call(dashboard.url, 'POST', '/api/auth/mode', { origin: dashboard.url }, { mode: 'password' });
    expect(reply.status, reply.body).toBe(200);
    expect((await call(dashboard.url, 'GET', '/api/projects/list')).status).toBe(401);
    const cookie = await setPassword(dashboard, (JSON.parse(reply.body) as { link: string }).link);
    expect((await call(dashboard.url, 'GET', '/api/projects/list', { cookie })).status).toBe(200);
  } finally {
    await dashboard.dispose();
  }
});

test('the release check refuses a version that does not fit or is not higher', async () => {
  const wrong = /^Invalid version/;
  for (const version of ['4.0.0', '2027.01.0', '2027.13.0', '2027.0.1', '2027.1.00', '2027.1', '2027.1.0-rc.1']) {
    expect.soft(await app.release(version, '2027-01-04'), version).toMatch(wrong);
  }
  expect(await app.release('2072.1.0', '2027-01-04')).toBe('CHANGELOG.md has no entry that starts with "## [2072.1.0] - 2072-01-"');
  expect(await app.release('2027.1.0', '2027-01-04', 'v2027.11.0')).toMatch(/does not match/);
  // Neither the refused tags nor a beta of the next month stop a release
  expect(await app.release('2027.10.0-beta.0', '2027-09-28')).toMatch(/ready/);
  expect(await app.release('2027.9.10', '2027-09-29')).toMatch(/ready/);
  expect(await app.release('2027.9.9', '2027-09-30')).toBe('v2027.9.9 is not higher than the release v2027.9.10');
  expect(await app.release('2027.10.0', '2027-10-01')).toMatch(/ready/);
  expect(await app.release('2027.10.0-beta.1', '2027-10-01')).toBe('v2027.10.0-beta.1 is not higher than the release v2027.10.0');
});
