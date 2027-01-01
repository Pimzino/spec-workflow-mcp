import { execFileSync, spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';

const repo = join(import.meta.dirname, '..');
const breaking = (version: string) => `### Breaking changes\n- What ${version} breaks.`;

/** A copy of the built package in a Git repository of its own, where the release check runs as in the release workflows. */
class Package {
  private constructor(readonly root: string) {}

  static async create(): Promise<Package> {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'specwf-versions-')));
    await cp(join(repo, 'dist'), join(root, 'dist'), { recursive: true });
    await symlink(join(repo, 'node_modules'), join(root, 'node_modules'));
    const made = new Package(root);
    made.git('init', '-q');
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

  /** What the release check says about the tag of this version. A refused tag is deleted again. */
  async release(version: string, date: string): Promise<string> {
    await this.commit(version, date);
    this.git('tag', `v${version}`);
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(repo, 'scripts/release/verify-tag.mjs'), `v${version}`, '.', 'notes.md'], { cwd: this.root, encoding: 'utf8' });
    if (status === 0) return stdout.trim();
    this.git('tag', '-d', `v${version}`);
    return stderr.match(/^Error: (.*)/m)![1];
  }
}

let app: Package;
test.beforeEach(async () => {
  app = await Package.create();
  await app.commit('3.3.0', '2026-12-31');
  app.git('tag', 'v3.3.0');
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

test('the release check refuses a version that does not fit or is not higher', async () => {
  const wrong = /^Invalid version/;
  for (const version of ['4.0.0', '2027.01.0', '2027.13.0', '2027.0.1', '2027.1.00', '2027.1', '2027.1.0-rc.1']) {
    expect.soft(await app.release(version, '2027-01-04'), version).toMatch(wrong);
  }
  expect(await app.release('2072.1.0', '2027-01-04')).toBe('CHANGELOG.md has no entry that starts with "## [2072.1.0] - 2072-01-"');
  // A beta of the next month does not stop a release in this one
  expect(await app.release('2027.10.0-beta.0', '2027-09-28')).toMatch(/ready/);
  expect(await app.release('2027.9.10', '2027-09-29')).toMatch(/ready/);
  expect(await app.release('2027.9.9', '2027-09-30')).toBe('The newest tag is v2027.9.10, not v2027.9.9');
  expect(await app.release('2027.10.0', '2027-10-01')).toMatch(/ready/);
  expect(await app.release('2027.10.0-beta.1', '2027-10-01')).toBe('The newest tag is v2027.10.0, not v2027.10.0-beta.1');
});
