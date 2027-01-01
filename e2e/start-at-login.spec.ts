import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test as base } from '@playwright/test';
import { freePort } from './helpers/dashboard';

/**
 * Makes a real entry in this computer's start at login, next to one you may already have, and removes it again.
 * Nothing logs out: `logIn` does what the system does with the entry at login.
 */
const CLI = join(import.meta.dirname, '..', 'dist', 'cli.js');
const WINDOWS = process.platform === 'win32';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const system = (program: string, ...args: string[]) => execFileSync(program, args, { encoding: 'utf8' });

const SYSTEMS: Partial<Record<NodeJS.Platform, { entries: (home: string) => Promise<string[]>; logIn: (entry: string, pid: number, home: string) => Promise<void> }>> = {
  darwin: {
    entries: (home) => readdir(join(home, 'Library', 'LaunchAgents')).catch(() => []),
    async logIn(entry, _pid, home) {
      const domain = `gui/${process.getuid!()}`;
      const service = `${domain}/${entry.replace('.plist', '')}`;
      spawnSync('launchctl', ['bootout', service]);
      await expect.poll(() => spawnSync('launchctl', ['print', service]).status, { timeout: 20_000 }).not.toBe(0);
      system('launchctl', 'bootstrap', domain, join(home, 'Library', 'LaunchAgents', entry));
    },
  },
  linux: {
    entries: async () => system('systemctl', '--user', 'list-unit-files', '--no-legend').split('\n').map((line) => line.split(' ')[0]!),
    async logIn(entry) {
      system('systemctl', '--user', 'stop', entry);
      system('systemctl', '--user', 'start', 'default.target');
    },
  },
  win32: {
    // A new user does not have the key yet
    entries: async () => spawnSync('reg', ['query', RUN_KEY], { encoding: 'utf8' }).stdout.split('\r\n').map((line) => line.trim().split(/\s{4}/)[0]!),
    async logIn(entry, pid) {
      if (pid > 0) process.kill(pid);
      const line = system('reg', 'query', RUN_KEY, '/v', entry).split('REG_SZ')[1]!.trim();
      spawn(line, { shell: true, stdio: 'ignore' });
    },
  },
};
const { entries, logIn } = SYSTEMS[process.platform]!;

class Computer {
  readonly transcript: string[] = [];
  command = [process.execPath, CLI];
  constructor(readonly root: string, readonly user: string, readonly home: string, readonly port: number) {}

  env = (extra: NodeJS.ProcessEnv = {}) => ({ ...process.env, HOME: this.user, USERPROFILE: this.user, SPEC_WORKFLOW_HOME: this.home, ...extra });
  entries = async () => (await entries(this.user)).filter((name) => name.includes('spec-workflow-mcp.')).sort();
  /** What it keeps in the home directory. */
  folder = async () => (await readdir(this.user)).filter((name) => name.startsWith('.spec-workflow-mcp.state-')).map((name) => join(this.user, name))[0];

  run(args: string[], extra?: NodeJS.ProcessEnv, timeout = 150_000): { code: number | null; text: string } {
    const [program, ...first] = this.command;
    const { status, stderr, stdout, error } = spawnSync(program!, [...first, ...args], { cwd: this.root, env: this.env(extra), encoding: 'utf8', timeout, shell: program === 'npx' && WINDOWS });
    this.transcript.push(`$ spec-workflow-mcp ${args.join(' ')}\n${stderr}${stdout}exit code ${status}\n`);
    if (error) throw error;
    return { code: status, text: stderr };
  }

  session = async () => JSON.parse(await readFile(join(this.home, 'activeSession.json'), 'utf8')) as { pid: number; url: string };
  state = () => fetch(`http://localhost:${this.port}/api/start-at-login`).then((reply) => reply.json(), () => 'not running');

  /** The process after this one. The dashboard answers a moment before it writes its session, so the file can be missing. */
  async nextProcess(before: number): Promise<number> {
    let pid: number | undefined;
    await expect.poll(async () => (pid = (await this.session().catch(() => null))?.pid) !== undefined && pid !== before, { timeout: 60_000 }).toBe(true);
    return pid!;
  }

  async expectRestart(before: number) {
    const pid = await this.nextProcess(before);
    await expect.poll(this.state, { timeout: 60_000 }).toEqual({ on: true, port: this.port });
    this.transcript.push(`Process ${before} is gone, process ${pid} answers\n`);
    return pid;
  }
}

const test = base.extend<{ computer: Computer }>({
  computer: async ({}, use, testInfo) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'login-')));
    // Each of these characters means something in a plist, a systemd unit or the registry
    const special = join(root, 'E2E & $HOME 50%');
    const home = join(special, 'state');
    // launchd always uses the real home directory. The others also work with one that has special characters.
    const user = process.platform === 'darwin' ? homedir() : special;
    await mkdir(home, { recursive: true });
    const computer = new Computer(root, user, home, await freePort());
    const before = await computer.entries();
    await use(computer);
    computer.command = [process.execPath, CLI];
    computer.run(['--start-at-login', 'off']);
    await writeFile(testInfo.outputPath('transcript.txt'), computer.transcript.join('\n'));
    expect(await computer.entries()).toEqual(before);
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  },
});
test.setTimeout(240_000);
// One after another, because each looks at all entries of this computer
test.describe.configure({ mode: 'default' });

test('it starts by itself with the same settings, and leaves nothing behind', async ({ computer }) => {
  const { home, port, root, user } = computer;
  const before = await computer.entries();
  expect(computer.run(['--start-at-login', 'status'])).toMatchObject({ code: 0, text: 'Start at login is off.\n' });
  const on = computer.run(['--start-at-login', 'on', '--port', String(port), '--no-shared-worktree-specs'], { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'false' });
  expect(on.text).toContain(`MCP server:  http://localhost:${port}/mcp`);
  expect(on.code).toBe(0);
  const added = (await computer.entries()).filter((name) => !before.includes(name));
  expect(added).toEqual([expect.stringContaining('spec-workflow-mcp.state-')]);
  const folder = (await computer.folder())!;
  if (!WINDOWS) expect((await stat(folder)).mode & 0o777).toBe(0o700);

  const call = async () => {
    const client = new Client({ name: 'e2e', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${port}/mcp`)));
    const { isError } = await client.callTool({ name: 'spec-workflow-guide', arguments: { projectPath: root } });
    await client.close();
    return isError;
  };
  expect(await call()).toBeFalsy();
  const second = computer.run(['--dashboard', '--no-open']);
  expect(second.code).toBe(1);
  expect(second.text).toContain('--start-at-login off');

  let { pid } = await computer.session();
  await logIn(added[0]!, pid, user);
  pid = await computer.expectRestart(pid);
  expect(await call()).toBeFalsy();
  const log = await readFile(join(folder, 'dashboard.log'), 'utf8');
  expect(log.match(/rate limit off/g)).toHaveLength(2);

  if (!WINDOWS) {
    process.kill(pid, 'SIGKILL');
    pid = await computer.expectRestart(pid);
  }

  // Again, as for an update: the port stays
  expect(computer.run(['--start-at-login', 'on']).text).toContain(`http://localhost:${port}/mcp`);
  await computer.expectRestart(pid);
  expect(JSON.parse(await readFile(join(folder, 'settings.json'), 'utf8'))).toMatchObject({ port, noSharedWorktreeSpecs: true, env: { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'false' } });

  // More requests than the limit allows, and the same folder in another spelling
  const limited = { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'true' };
  expect(computer.run(['--start-at-login', 'on'], limited).code).toBe(0);
  await expect.poll(computer.state).toEqual({ on: true, port });
  await expect.poll(async () => (await fetch(`http://localhost:${port}/api/projects/list`)).status, { intervals: [0] }).toBe(429);
  expect(computer.run(['--start-at-login', 'status']).code).toBe(0);
  expect(computer.run(['--start-at-login', 'off'], { SPEC_WORKFLOW_HOME: home + sep })).toMatchObject({ code: 0, text: 'Start at login is off.\n' });
  expect(await computer.state()).toBe('not running');
  expect(await computer.entries()).toEqual(before);
  expect(await computer.folder()).toBeUndefined();
  expect(existsSync(join(home, 'activeSession.json'))).toBe(false);
  expect(computer.run(['--start-at-login', 'off']).code).toBe(0);
});

test('it explains what is in the way, and changes nothing', async ({ computer }) => {
  const before = await computer.entries();
  const { home, port, root } = computer;
  const refused = (args: string[], message: string, extra?: NodeJS.ProcessEnv, expected = 1) => {
    const { code, text } = computer.run(['--start-at-login', ...args], extra);
    expect(text).toContain(message);
    expect(code).toBe(expected);
  };
  refused(['maybe'], 'needs on, off or status, not "maybe"');

  // Only the dashboard itself notices this, so its log has the reason
  await mkdir(join(home, 'activeSession.json'));
  refused(['on', '--port', String(port)], 'Could not start:');
  await rm(join(home, 'activeSession.json'), { recursive: true });

  const other = createServer().listen(port, '127.0.0.1');
  await expect.poll(() => other.listening).toBe(true);
  refused(['on', '--port', String(port)], `Port ${port} is already in use`);
  await new Promise((resolve) => other.close(resolve));

  const dashboard = spawn(process.execPath, [CLI, '--dashboard', '--no-open', '--port', String(port)], { env: computer.env(), stdio: 'ignore' });
  await expect.poll(computer.state, { timeout: 30_000 }).toEqual({ on: false, port });
  refused(['on', '--port', String(port), '--auth', 'password'], 'A dashboard is already running');
  expect(existsSync(join(home, 'auth.db'))).toBe(false);
  dashboard.kill();
  await expect.poll(computer.state).toBe('not running');
  expect(await computer.entries()).toEqual(before);
  expect(await computer.folder()).toBeUndefined();

  // An update that is refused leaves the one that runs alone
  expect(computer.run(['--start-at-login', 'on', '--port', String(port)]).code).toBe(0);
  const { pid } = await computer.session();
  refused(['on'], 'must be a full path', { SPEC_WORKFLOW_SHARED_ROOT: 'specs' });
  refused(['on'], 'It listens on 0.0.0.0', { SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0' }, 78);
  await cp(join(CLI, '..'), join(root, 'dlx', 'package', 'dist'), { recursive: true });
  await cp(join(CLI, '..', '..', 'package.json'), join(root, 'dlx', 'package', 'package.json'));
  await symlink(join(CLI, '..', '..', 'node_modules'), join(root, 'dlx', 'node_modules'), 'junction');
  computer.command = [process.execPath, join(root, 'dlx', 'package', 'dist', 'cli.js')];
  refused(['on'], 'This copy of Spec Workflow is temporary');
  expect(await computer.state()).toEqual({ on: true, port });
  expect((await computer.session()).pid).toBe(pid);
});

test('on Windows, it ends only a process that is its own dashboard', async ({ computer }) => {
  test.skip(!WINDOWS, 'launchd and systemd know which process they started');
  const { home, port, root } = computer;
  const url = `http://localhost:${port}`;
  const sessionFile = join(home, 'activeSession.json');
  expect(computer.run(['--start-at-login', 'on', '--port', String(port)]).code).toBe(0);
  const before = await computer.entries();
  const session = await computer.session();

  // After a restart of the computer: another dashboard was faster on the port, and another program has the old process ID
  process.kill(session.pid);
  await expect.poll(computer.state).toBe('not running');
  const program = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const dashboard = spawn(process.execPath, [CLI, '--dashboard', '--no-open', '--port', String(port)], { env: computer.env({ SPEC_WORKFLOW_HOME: join(root, 'other') }), stdio: 'ignore' });
  const isRunning = () => { try { return process.kill(program.pid!, 0); } catch { return false; } };
  try {
    await expect.poll(computer.state, { timeout: 30_000 }).toEqual({ on: false, port });
    await writeFile(sessionFile, JSON.stringify({ ...session, pid: program.pid }));
    for (const action of ['off', 'on']) {
      const { code, text } = computer.run(['--start-at-login', action]);
      computer.transcript.push(`The other program (process ${program.pid}) ${isRunning() ? 'still runs' : 'was ended'}\n`);
      expect(isRunning()).toBe(true);
      expect(text).toContain(`No dashboard at ${url} says that it is process ${program.pid}, so nothing was ended.`);
      expect(code).toBe(1);
      expect(await computer.entries()).toEqual(before);
    }
    expect(computer.run(['--start-at-login', 'status'])).toMatchObject({ code: 1, text: expect.stringContaining('The dashboard is not running now.') });
    // What the message says
    await rm(sessionFile);
    expect(computer.run(['--start-at-login', 'off'])).toMatchObject({ code: 0, text: 'Start at login is off.\n' });
    expect(isRunning()).toBe(true);
    expect(await computer.state()).toEqual({ on: false, port });
  } finally {
    program.kill();
    dashboard.kill();
  }
});

test('a login that is turned on later stays on, and a refusal is not repeated', async ({ computer }) => {
  const { home, port, user } = computer;
  const url = `http://localhost:${port}`;
  const status = () => fetch(`${url}/api/auth/session`).then((reply) => reply.status, () => 0);
  expect(computer.run(['--start-at-login', 'on', '--port', String(port)]).code).toBe(0);
  const turnedOn = await fetch(`${url}/api/auth/mode`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: '{"mode":"password"}' });
  expect(turnedOn.status).toBe(200);
  expect(await status()).toBe(401);

  const entry = (await computer.entries()).find((name) => name.includes('.state-'))!;
  const { pid } = await computer.session();
  await logIn(entry, pid, user);
  await computer.nextProcess(pid);
  await expect.poll(status, { timeout: 60_000 }).toBe(401);

  // Given with the command, it is saved as the choice and not as a setting of the entry, which would undo a later one
  const on = computer.run(['--start-at-login', 'on'], { SPEC_WORKFLOW_AUTH: 'accounts' });
  expect(on.text).toContain('Open this link to create the first account.');
  expect(on.text).toContain(`${url}/setup#`);
  const folder = (await computer.folder())!;
  expect(await readFile(join(folder, 'settings.json'), 'utf8')).not.toContain('SPEC_WORKFLOW_AUTH');

  // Half of the login is gone: it does not start, says why, and does not try again and again
  const last = await computer.session();
  await logIn(entry, last.pid, user);
  const next = await computer.nextProcess(last.pid);
  await expect.poll(status, { timeout: 60_000 }).toBe(401);
  process.kill(next, WINDOWS ? undefined : 'SIGTERM');
  await expect.poll(status).toBe(0);
  await expect.poll(() => rm(join(home, 'auth.db'), { maxRetries: 10 }).then(() => true, () => false)).toBe(true);
  await logIn(entry, -1, user);
  const log = () => readFile(join(folder, 'dashboard.log'), 'utf8');
  const refusals = async () => (await log()).split('auth.db does not know about the login').length - 1;
  await expect.poll(refusals, { timeout: 60_000 }).toBe(1);
  // It would have tried again after 30 seconds
  await new Promise((resolve) => setTimeout(resolve, 45_000));
  expect(await refusals()).toBe(1);
  expect(computer.run(['--start-at-login', 'status']).text).toContain('The dashboard is not running now. The log says why.');
  computer.transcript.push(`Log:\n${(await log()).replace(/setup#\S+/g, 'setup#...')}`);
});

test('started with npx, it works without the cache of npx', async ({ computer }) => {
  const { PACKED } = process.env;
  test.skip(!PACKED, 'Set PACKED to the file that `npm pack` made');
  // With an empty cache, npm alone takes 75 to 95 seconds on Windows to unpack all packages, and sometimes longer
  test.setTimeout(600_000);
  const cache = join(computer.root, 'npm cache');
  const npx = { npm_config_cache: cache };
  computer.command = ['npx', '-y', WINDOWS ? `--package="${PACKED}"` : `--package=${PACKED}`, 'spec-workflow-mcp'];
  const on = computer.run(['--start-at-login', 'on', '--port', String(computer.port)], npx, 400_000);
  expect(on.text).toContain('Start at login is on.');
  await rm(cache, { recursive: true, maxRetries: 10 });
  const { pid } = await computer.session();
  await logIn((await computer.entries()).find((name) => name.includes('.state-'))!, pid, computer.user);
  await computer.expectRestart(pid);
  expect(await (await fetch(`http://localhost:${computer.port}/`)).text()).toContain('<script');
});
