import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { pathToFileURL } from 'url';
import { DashboardSessionManager } from '../dashboard-session.js';
import { SPEC_WORKFLOW_HOME_ENV } from '../global-dir.js';
import { ProjectRegistry } from '../project-registry.js';
import { runExclusive, withFileLock, writeFileAtomic } from '../atomic-file.js';

let home: string;
let registryPath: string;
const originalHome = process.env[SPEC_WORKFLOW_HOME_ENV];

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  home = await fs.mkdtemp(join(tmpdir(), 'specwf-json-'));
  registryPath = join(home, 'activeProjects.json');
  process.env[SPEC_WORKFLOW_HOME_ENV] = home;
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (originalHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
  else process.env[SPEC_WORKFLOW_HOME_ENV] = originalHome;
  await fs.rm(home, { recursive: true, force: true });
});

describe('project registry', () => {
  it('keeps every project when many are registered at once', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, index) => new ProjectRegistry().registerProject(`/tmp/project-${index}`, process.pid)));
    expect(await new ProjectRegistry().getAllProjects()).toHaveLength(20);
    expect(await fs.readdir(home)).toEqual(['activeProjects.json']);
  });

  it('keeps every project when several processes register at once', async () => {
    const script = join(home, 'register.mts');
    await fs.writeFile(script, `
      import { ProjectRegistry } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../project-registry.ts')).href)};
      const registry = new ProjectRegistry();
      for (let index = 0; index < 10; index++) await registry.registerProject(\`/tmp/\${process.argv[2]}-\${index}\`, ${process.pid});
    `);
    const codes = await Promise.all(['a', 'b', 'c', 'd'].map(name => new Promise(resolve => {
      spawn(process.execPath, ['--import', 'tsx', script, name], { stdio: 'inherit' }).on('exit', resolve);
    })));
    expect(codes).toEqual([0, 0, 0, 0]);
    expect(await new ProjectRegistry().getAllProjects()).toHaveLength(40);
  }, 60000);

  it('keeps the known projects while the file is damaged, and repairs it on the next change', async () => {
    const registry = new ProjectRegistry();
    await registry.registerProject('/tmp/one', process.pid);
    for (const damaged of ['{"half', '', 'null', '[]']) {
      await fs.writeFile(registryPath, damaged);
      expect(await registry.getAllProjects(), damaged).toMatchObject([{ projectPath: resolve('/tmp/one') }]);
    }
    await registry.registerProject('/tmp/two', process.pid);
    expect(await new ProjectRegistry().getAllProjects()).toHaveLength(2);
    expect((await fs.readdir(home)).some(name => name.startsWith('activeProjects.json.corrupted.'))).toBe(true);
  });

  it('ignores entries without a path', async () => {
    await fs.writeFile(registryPath, JSON.stringify({ a: null, b: {}, c: { projectPath: '/tmp/c', instances: [null, { pid: 1 }] } }));
    expect(await new ProjectRegistry().getAllProjects()).toMatchObject([{ projectId: 'c', projectPath: resolve('/tmp/c'), instances: [{ pid: 1 }] }]);
  });

  it('can be read when it is not a file', async () => {
    await fs.mkdir(registryPath);
    expect(await new ProjectRegistry().getAllProjects()).toEqual([]);
    await expect(new ProjectRegistry().registerProject('/tmp/one', process.pid)).rejects.toThrow();
  });
});

it('treats a damaged session file as no dashboard', async () => {
  await fs.writeFile(join(home, 'activeSession.json'), '{"url":');
  expect(await new DashboardSessionManager().getDashboardSession()).toBeNull();
});

describe('locks', () => {
  it('take over a lock that a dead process left behind', async () => {
    const lock = join(home, 'x.lock');
    await fs.writeFile(lock, 'dead');
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(lock, past, past);
    let active = 0;
    await Promise.all([1, 2, 3].map(() => withFileLock(join(home, 'x'), async () => {
      expect(++active).toBe(1);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
    })));
    expect(await fs.readdir(home)).toEqual([]);
  });

  describe('with something else in the place of the lock file', () => {
    const lock = () => join(home, 'x.lock');
    const save = () => withFileLock(join(home, 'x'), async () => 'done');
    /** Not dead yet, so it is looked at both before and after its time is over. */
    const age = async (path: string, seconds = 9) => {
      const time = new Date(Date.now() - seconds * 1000);
      await fs.lutimes(path, time, time);
    };

    it.skipIf(process.platform === 'win32').each([
      ['a link to nothing', (): Promise<void> => fs.symlink(join(home, 'gone'), lock())],
      ['a link to a device', () => fs.symlink('/dev/zero', lock())],
      ['a pipe', async (): Promise<void> => void execFileSync('mkfifo', [lock()])]
    ] as const)('go on after %s', async (_, put) => {
      await put();
      await age(lock());
      expect(await save()).toBe('done');
      expect(await fs.readdir(home)).toEqual([]);
    });

    it('say so when it is a folder, and leave that alone', async () => {
      await fs.mkdir(lock());
      await fs.writeFile(join(lock(), 'mine'), '');
      await expect(save()).rejects.toMatchObject({ name: 'UserError', message: expect.stringContaining('x.lock') });
      expect(await fs.readdir(lock())).toEqual(['mine']);
    });

    it('say so when it is a folder beside a dead lock', async () => {
      await fs.writeFile(lock(), 'dead');
      await age(lock(), 60);
      await fs.mkdir(`${lock()}.takeover`);
      await expect(save()).rejects.toMatchObject({ name: 'UserError', message: expect.stringContaining('x.lock.takeover') });
    });
  });

  it('check again before each try', async () => {
    await fs.writeFile(join(home, 'x.lock'), 'somebody');
    let tries = 0;
    const moved = new Error('moved');
    await expect(withFileLock(join(home, 'x'), async () => 'done', async () => { if (++tries === 3) throw moved; })).rejects.toBe(moved);
    expect(await fs.readFile(join(home, 'x.lock'), 'utf-8')).toBe('somebody');
  });

  it('take over a lock from the future', async () => {
    const lock = join(home, 'x.lock');
    await fs.writeFile(lock, 'dead');
    const future = new Date(Date.now() + 3_600_000);
    await fs.utimes(lock, future, future);
    expect(await withFileLock(join(home, 'x'), async () => 'done')).toBe('done');
  });

  describe('left by a process', () => {
    /** Starts a process that takes the lock and holds it. Resolves with the content of the lock. */
    async function hold(target: string) {
      const script = join(home, 'hold.mts');
      await fs.writeFile(script, `
        import { withFileLock } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../atomic-file.ts')).href)};
        await withFileLock(process.argv[2], () => new Promise(resolve => { console.log('locked'); setTimeout(resolve, 60000); }));
      `);
      const child = spawn(process.execPath, ['--import', 'tsx', script, target], { stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise(resolve => child.stdout.once('data', resolve));
      return { child, content: await fs.readFile(`${target}.lock`, 'utf-8') };
    }

    it('that was killed is taken over at once, one that runs is waited for', async () => {
      const target = join(home, 'x');
      const { child, content } = await hold(target);
      let taken = false;
      const waiting = withFileLock(target, async () => { taken = true; return Date.now(); });
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(taken).toBe(false);
      const killed = Date.now();
      child.kill('SIGKILL');
      expect(await waiting - killed).toBeLessThan(3000);

      // The same process id means nothing on another machine or in another container
      await fs.writeFile(`${target}.lock`, JSON.stringify({ ...JSON.parse(content), host: 'elsewhere' }));
      taken = false;
      const patient = withFileLock(target, async () => { taken = true; });
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(taken).toBe(false);
      const past = new Date(Date.now() - 60_000);
      await fs.utimes(`${target}.lock`, past, past);
      await patient;
      expect((await fs.readdir(home)).filter(name => name.includes('.lock'))).toEqual([]);
    }, 60000);
  });

  it('let only one in after a dead lock, whoever is slow', async () => {
    // Each spelling of the path is a separate queue, as if it were another process
    const spellings = Array.from({ length: 12 }, (_, index) => `${home}/${'./'.repeat(index)}x`);
    const past = new Date(Date.now() - 60_000);
    let active = 0;
    let most = 0;
    for (let round = 0; round < 40; round++) {
      await fs.writeFile(join(home, 'x.lock'), 'dead');
      await fs.utimes(join(home, 'x.lock'), past, past);
      if (round % 2) {
        await fs.writeFile(join(home, 'x.lock.takeover'), 'dead too');
        await fs.utimes(join(home, 'x.lock.takeover'), past, past);
      }
      await Promise.all(spellings.map(path => withFileLock(path, async () => {
        most = Math.max(most, ++active);
        await new Promise(resolve => setTimeout(resolve, 1));
        active--;
      })));
    }
    expect(most).toBe(1);
    expect((await fs.readdir(home)).filter(name => name.includes('.lock'))).toEqual([]);
  }, 60000);

  it('continue after a failed task', async () => {
    const failed = runExclusive('k', async () => { throw new Error('no'); });
    const next = runExclusive('k', async () => 'yes');
    await expect(failed).rejects.toThrow('no');
    expect(await next).toBe('yes');
  });
});

it('writes atomically without loose files and keeps the permissions', async () => {
  const path = join(home, 'a.md');
  await fs.writeFile(path, 'old', { mode: 0o600 });
  await Promise.all(['one', 'two', 'three'].map(content => writeFileAtomic(path, content)));
  expect(['one', 'two', 'three']).toContain(await fs.readFile(path, 'utf-8'));
  // Windows has no such permission bits
  if (process.platform !== 'win32') expect((await fs.stat(path)).mode & 0o777).toBe(0o600);
  expect(await fs.readdir(home)).toEqual(['a.md']);
});

describe('a lock that Windows refuses', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const refused = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });

  beforeEach(() => { Object.defineProperty(process, 'platform', { ...platform, value: 'win32' }); });
  afterEach(() => { Object.defineProperty(process, 'platform', platform); });

  it('is tried again, because a deleted lock file may still be open', async () => {
    vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(refused).mockRejectedValueOnce(refused);
    expect(await withFileLock(registryPath, async () => 'done')).toBe('done');
  });

  it('is an error after a while, because the folder may not be written to at all', async () => {
    vi.spyOn(fs, 'writeFile').mockRejectedValue(refused);
    await expect(withFileLock(registryPath, async () => 'done')).rejects.toBe(refused);
  }, 10_000);
});
