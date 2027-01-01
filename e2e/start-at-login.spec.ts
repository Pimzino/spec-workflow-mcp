import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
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
const AGENTS = join(homedir(), 'Library', 'LaunchAgents');
const system = (program: string, ...args: string[]) => execFileSync(program, args, { encoding: 'utf8' });

const SYSTEMS: Partial<Record<NodeJS.Platform, { entries: () => Promise<string[]>; logIn: (entry: string, pid: number) => Promise<void> }>> = {
  darwin: {
    entries: () => readdir(AGENTS).catch(() => []),
    async logIn(entry) {
      const domain = `gui/${process.getuid!()}`;
      const service = `${domain}/${entry.replace('.plist', '')}`;
      spawnSync('launchctl', ['bootout', service]);
      await expect.poll(() => spawnSync('launchctl', ['print', service]).status, { timeout: 20_000 }).not.toBe(0);
      system('launchctl', 'bootstrap', domain, join(AGENTS, entry));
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
      process.kill(pid);
      const line = system('reg', 'query', RUN_KEY, '/v', entry).split('REG_SZ')[1]!.trim();
      spawn(line, { shell: true, stdio: 'ignore' });
    },
  },
};
const { entries, logIn } = SYSTEMS[process.platform]!;
const ours = async () => (await entries()).filter((name) => name.includes('spec-workflow-mcp.')).sort();

class Computer {
  readonly transcript: string[] = [];
  command = [process.execPath, CLI];
  constructor(readonly root: string, readonly home: string, readonly port: number) {}

  env = (extra: NodeJS.ProcessEnv = {}) => ({ ...process.env, SPEC_WORKFLOW_HOME: this.home, ...extra });

  run(args: string[], extra?: NodeJS.ProcessEnv): { code: number | null; text: string } {
    const [program, ...first] = this.command;
    const { status, stderr, stdout } = spawnSync(program!, [...first, ...args], { cwd: this.root, env: this.env(extra), encoding: 'utf8', timeout: 150_000, shell: program === 'npx' && WINDOWS });
    this.transcript.push(`$ spec-workflow-mcp ${args.join(' ')}\n${stderr}${stdout}exit code ${status}\n`);
    return { code: status, text: stderr };
  }

  session = async () => JSON.parse(await readFile(join(this.home, 'activeSession.json'), 'utf8')) as { pid: number; url: string };
  state = () => fetch(`http://localhost:${this.port}/api/start-at-login`).then((reply) => reply.json(), () => 'not running');

  async expectRestart(before: number) {
    await expect.poll(async () => (await this.session().catch(() => null))?.pid, { timeout: 60_000 }).not.toBe(before);
    await expect.poll(this.state, { timeout: 60_000 }).toEqual({ on: true, port: this.port });
    const { pid } = await this.session();
    this.transcript.push(`Process ${before} is gone, process ${pid} answers\n`);
    return pid;
  }
}

const test = base.extend<{ computer: Computer }>({
  computer: async ({}, use, testInfo) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'login-')));
    // Each of these characters means something in a plist, a systemd unit or the registry
    const home = join(root, 'E2E & $HOME 50%');
    await mkdir(home);
    const before = await ours();
    const computer = new Computer(root, home, await freePort());
    await use(computer);
    computer.command = [process.execPath, CLI];
    computer.run(['--start-at-login', 'off']);
    await writeFile(testInfo.outputPath('transcript.txt'), computer.transcript.join('\n'));
    expect(await ours()).toEqual(before);
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  },
});
test.setTimeout(240_000);
// One after another, because each looks at all entries of this computer
test.describe.configure({ mode: 'default' });

test('it starts by itself with the same settings, and leaves nothing behind', async ({ computer }) => {
  const { home, port, root } = computer;
  const before = await ours();
  expect(computer.run(['--start-at-login', 'status'])).toMatchObject({ code: 0, text: 'Start at login is off.\n' });
  const on = computer.run(['--start-at-login', 'on', '--port', String(port), '--no-shared-worktree-specs'], { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'false' });
  expect(on.text).toContain(`MCP server:  http://localhost:${port}/mcp`);
  expect(on.code).toBe(0);
  const added = (await ours()).filter((name) => !before.includes(name));
  expect(added).toEqual([expect.stringContaining('E2EHOME50')]);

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
  await logIn(added[0]!, pid);
  pid = await computer.expectRestart(pid);
  expect(await call()).toBeFalsy();
  const log = await readFile(join(home, 'start-at-login', 'dashboard.log'), 'utf8');
  expect(log.match(/rate limit off/g)).toHaveLength(2);

  if (!WINDOWS) {
    process.kill(pid, 'SIGKILL');
    pid = await computer.expectRestart(pid);
  }

  // Again, as for an update: the port stays
  expect(computer.run(['--start-at-login', 'on']).text).toContain(`http://localhost:${port}/mcp`);
  await computer.expectRestart(pid);
  expect(JSON.parse(await readFile(join(home, 'start-at-login', 'settings.json'), 'utf8'))).toMatchObject({ port, noSharedWorktreeSpecs: true, env: { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'false' } });

  expect(computer.run(['--start-at-login', 'off'])).toMatchObject({ code: 0, text: 'Start at login is off.\n' });
  expect(await computer.state()).toBe('not running');
  expect(await ours()).toEqual(before);
  for (const name of ['start-at-login', 'activeSession.json']) expect(existsSync(join(home, name)), name).toBe(false);
  expect(computer.run(['--start-at-login', 'off']).code).toBe(0);
});

test('it explains what is in the way, and changes nothing', async ({ computer }) => {
  const before = await ours();
  const { port } = computer;
  const refused = (args: string[], message: string, extra?: NodeJS.ProcessEnv) => {
    const { code, text } = computer.run(['--start-at-login', ...args], extra);
    expect(text).toContain(message);
    expect(code).toBe(1);
  };
  refused(['maybe'], 'needs on, off or status, not "maybe"');
  refused(['on', '--port', String(port)], 'must be a full path', { SPEC_WORKFLOW_SHARED_ROOT: 'specs' });
  // The dashboard itself refuses this, so its log has the reason
  refused(['on', '--port', String(port)], 'requires explicit allowExternalAccess=true', { SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0' });

  const other = createServer().listen(port, '127.0.0.1');
  await expect.poll(() => other.listening).toBe(true);
  refused(['on', '--port', String(port)], `Port ${port} is already in use`);
  await new Promise((resolve) => other.close(resolve));

  const dashboard = spawn(process.execPath, [CLI, '--dashboard', '--no-open', '--port', String(port)], { env: computer.env(), stdio: 'ignore' });
  await expect.poll(computer.state, { timeout: 30_000 }).toEqual({ on: false, port });
  refused(['on', '--port', String(port)], 'A dashboard is already running');
  dashboard.kill();

  expect(await ours()).toEqual(before);
  expect(existsSync(join(computer.home, 'start-at-login'))).toBe(false);
});

test('started with npx, it works without the cache of npx', async ({ computer }) => {
  const { PACKED } = process.env;
  test.skip(!PACKED, 'Set PACKED to the file that `npm pack` made');
  const cache = join(computer.root, 'npm cache');
  const npx = { npm_config_cache: cache };
  computer.command = ['npx', '-y', WINDOWS ? `--package="${PACKED}"` : `--package=${PACKED}`, 'spec-workflow-mcp'];
  const on = computer.run(['--start-at-login', 'on', '--port', String(computer.port)], npx);
  expect(on.text).toContain('Start at login is on.');
  await rm(cache, { recursive: true, maxRetries: 10 });
  const { pid } = await computer.session();
  await logIn((await ours()).find((name) => name.includes('E2EHOME50'))!, pid);
  await computer.expectRestart(pid);
  expect(await (await fetch(`http://localhost:${computer.port}/`)).text()).toContain('<script');
});
