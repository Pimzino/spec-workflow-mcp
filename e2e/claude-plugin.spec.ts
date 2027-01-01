import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import type { Dashboard } from './helpers/dashboard';
import { ADMIN, call, codeIn, cookieOf, inDatabase, PASSWORD, setPassword, test as base } from './helpers/login';
import { expect } from './helpers/test';

const MARKETPLACE = join(import.meta.dirname, '..');
const PLUGIN = 'spec-workflow@spec-workflow-mcp-marketplace';
const { CLAUDE_PATH } = process.env;

interface Claude {
  /** Also changes the settings of an installed plugin. */
  install: (settings: Record<string, string>) => Promise<void>;
  /** What `claude mcp list` says about the server of the plugin. */
  status: () => Promise<string>;
}

const test = base.extend<{ config: string; claude: Claude }>({
  config: async ({}, use) => {
    const config = await mkdtemp(join(tmpdir(), 'claude-config-'));
    await use(config);
    await rm(config, { recursive: true });
  },
  claude: async ({ config }, use, testInfo) => {
    // A macOS Keychain that never has anything, so Claude Code keeps secrets in this configuration and not in your keychain
    const bin = join(config, 'bin');
    await mkdir(bin);
    await writeFile(join(bin, 'security'), '#!/bin/sh\nexit 44\n', { mode: 0o755 });
    // Nothing else from this terminal, so your own configuration stays as it is
    const env = { PATH: `${bin}${delimiter}${process.env.PATH}`, HOME: config, CLAUDE_CONFIG_DIR: config };
    const transcript: string[] = [];
    const run = async (...args: string[]) => {
      const { stdout } = await promisify(execFile)(CLAUDE_PATH!, args, { env, cwd: config });
      transcript.push(`$ claude ${args.join(' ')}\n${stdout}`);
      return stdout;
    };
    await run('--version');
    expect(await run('plugin', 'validate', MARKETPLACE)).toContain('Validation passed');
    await run('plugin', 'marketplace', 'add', MARKETPLACE);
    await use({
      install: async (settings) => void (await run('plugin', 'install', PLUGIN, ...Object.entries(settings).flatMap(([name, value]) => ['--config', `${name}=${value}`]))),
      status: () => run('mcp', 'list'),
    });
    await writeFile(testInfo.outputPath('transcript.txt'), transcript.join('\n').replace(/swm_[\w-]+/g, 'swm_...'));
  },
});
test.skip(!CLAUDE_PATH, 'Set CLAUDE_PATH to the full path of Claude Code');

const addressOf = ({ url }: Dashboard) => `http://127.0.0.1:${new URL(url).port}/mcp (HTTP)`;
const portOf = ({ url }: Dashboard) => new URL(url).port;

async function createToken(dashboard: Dashboard, headers: Record<string, string>): Promise<{ id: string; token: string }> {
  const reply = await call(dashboard.url, 'POST', '/api/auth/tokens', headers, { name: 'plugin', password: PASSWORD });
  expect(reply.status, reply.body).toBe(200);
  const [{ id }] = JSON.parse((await call(dashboard.url, 'GET', '/api/auth/tokens', headers)).body) as [{ id: string }];
  return { id, token: (JSON.parse(reply.body) as { token: string }).token };
}

test.describe('without a login', () => {
  test.use({ args: [] });
  test('the plugin connects Claude Code to the running dashboard', async ({ claude, dashboard }) => {
    await claude.install({ port: portOf(dashboard) });
    expect(await claude.status()).toContain(`${addressOf(dashboard)} - ✔ Connected`);
  });
});

test('with a login, it needs a token that still works, and keeps it out of the settings', async ({ claude, config, dashboard }) => {
  const headers = { origin: dashboard.url, cookie: await setPassword(dashboard) };
  const { id, token } = await createToken(dashboard, headers);
  const refused = `${addressOf(dashboard)} - ✘ Failed to connect`;
  await claude.install({ port: portOf(dashboard) });
  expect(await claude.status()).toContain(refused);
  await claude.install({ token: 'swm_wrong' });
  expect(await claude.status()).toContain(refused);

  await claude.install({ token });
  expect(await claude.status()).toContain(`${addressOf(dashboard)} - ✔ Connected`);
  expect(await readFile(join(config, 'settings.json'), 'utf8')).not.toContain('swm_');

  expect((await call(dashboard.url, 'DELETE', `/api/auth/tokens/${id}`, headers)).status).toBe(200);
  expect(await claude.status()).toContain(refused);
});

test.describe('with accounts', () => {
  test.use({ args: ['--auth', 'accounts'] });
  test('a token works until it is paused', async ({ claude, dashboard }) => {
    const reply = await call(dashboard.url, 'POST', '/api/auth/link', { origin: dashboard.url }, { code: codeIn(dashboard.log), password: PASSWORD, ...ADMIN });
    const { token } = await createToken(dashboard, { origin: dashboard.url, cookie: cookieOf(reply) });
    await claude.install({ port: portOf(dashboard), token });
    expect(await claude.status()).toContain(`${addressOf(dashboard)} - ✔ Connected`);
    // As for somebody who came in with a company login that is not there any more. company-login.spec.ts waits the 7 days
    inDatabase(dashboard, (db) => db.exec("UPDATE user SET method = 'sso'"));
    expect(await claude.status()).toContain(`${addressOf(dashboard)} - ✘ Failed to connect`);
  });
});
