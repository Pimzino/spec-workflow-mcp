import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { resolveGitRoot, resolveGitWorkspaceRoot, SPEC_WORKFLOW_SHARED_ROOT_ENV } from '../git-utils.js';

vi.setConfig({ testTimeout: 60_000 });

const originalRoot = process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV];
let temp: string;
const git = (cwd: string, ...args: string[]) => execFileSync('git', [
  '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'protocol.file.allow=always', '-c', 'commit.gpgsign=false', ...args
], { cwd, stdio: 'pipe' });

async function repo(name: string): Promise<string> {
  const path = join(temp, name);
  await fs.mkdir(path, { recursive: true });
  git(path, 'init');
  git(path, 'commit', '--allow-empty', '-m', 'first');
  return path;
}

beforeEach(async () => {
  delete process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV];
  temp = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'specwf-git-')));
});

afterEach(async () => {
  if (originalRoot !== undefined) process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV] = originalRoot;
  await fs.rm(temp, { recursive: true, force: true });
});

it('finds the main repository, also with .git and shell characters in the path', async () => {
  const main = await repo('me.github.io $(x) & co/app.git-tools');
  await fs.mkdir(join(main, 'src'));
  git(main, 'worktree', 'add', '-b', 'feature', join(temp, 'my.git wt'));
  expect(resolve(resolveGitRoot(main))).toBe(main);
  expect(resolve(resolveGitRoot(join(main, 'src')))).toBe(main);
  expect(resolve(resolveGitRoot(join(temp, 'my.git wt')))).toBe(main);
  expect(resolve(resolveGitWorkspaceRoot(join(main, 'src')))).toBe(main);
});

it('uses the folder of a submodule, also from a worktree of it', async () => {
  const library = await repo('library');
  const parent = await repo('parent');
  git(parent, 'submodule', 'add', library, 'libs/library');
  const submodule = join(parent, 'libs', 'library');
  await fs.mkdir(join(submodule, 'src'));
  git(submodule, 'worktree', 'add', join(temp, 'library-wt'));
  expect(resolve(resolveGitRoot(submodule))).toBe(submodule);
  expect(resolve(resolveGitRoot(join(submodule, 'src')))).toBe(submodule);
  expect(resolve(resolveGitRoot(join(temp, 'library-wt')))).toBe(submodule);
});

it('keeps the folder itself for bare repositories and their worktrees', async () => {
  const main = await repo('main');
  const bare = join(temp, 'bare.git');
  git(temp, 'clone', '--bare', main, bare);
  git(bare, 'worktree', 'add', join(temp, 'bare-wt'));
  expect(resolve(resolveGitRoot(bare))).toBe(bare);
  expect(resolve(resolveGitRoot(join(temp, 'bare-wt')))).toBe(join(temp, 'bare-wt'));
});
