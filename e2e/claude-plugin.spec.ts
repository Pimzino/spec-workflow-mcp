import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { Dashboard } from './helpers/dashboard';
import { expect, test as base } from './helpers/test';

const MARKETPLACE = join(import.meta.dirname, '..');
const PLUGIN = 'spec-workflow@spec-workflow-mcp-marketplace';
const { CLAUDE_PATH } = process.env;

const test = base.extend<{ config: string; claude: (...args: string[]) => Promise<string> }>({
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
    await use(async (...args) => {
      const { stdout } = await promisify(execFile)(CLAUDE_PATH!, args, { env, cwd: config });
      transcript.push(`$ claude ${args.join(' ')}\n${stdout}`);
      return stdout;
    });
    await testInfo.attach('transcript.txt', { body: transcript.join('\n'), contentType: 'text/plain' });
  },
});
test.skip(!CLAUDE_PATH, 'Set CLAUDE_PATH to the full path of Claude Code');

test('the plugin connects Claude Code to the running dashboard', async ({ claude }) => {
  const dashboard = await Dashboard.create();
  try {
    await dashboard.start();
    const { port } = new URL(dashboard.url);
    expect(await claude('plugin', 'validate', MARKETPLACE)).toContain('Validation passed');
    await claude('plugin', 'marketplace', 'add', MARKETPLACE);
    await claude('plugin', 'install', PLUGIN, '--config', `port=${port}`);
    expect(await claude('mcp', 'list')).toContain(`http://127.0.0.1:${port}/mcp (HTTP) - ✔ Connected`);
  } finally {
    await dashboard.dispose();
  }
});

test('it sends the access token, and keeps it out of the settings', async ({ claude, config }) => {
  const sent = new Set<string | undefined>();
  const server = createServer((request, response) => {
    sent.add(request.headers.authorization);
    response.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  try {
    await expect.poll(() => server.listening).toBe(true);
    await claude('plugin', 'marketplace', 'add', MARKETPLACE);
    await claude('plugin', 'install', PLUGIN, '--config', `port=${(server.address() as AddressInfo).port}`, '--config', 'token=swm_test');
    await claude('mcp', 'list');
    expect([...sent]).toEqual(['Bearer swm_test']);
    expect(await readFile(join(config, 'settings.json'), 'utf8')).not.toContain('swm_test');
  } finally {
    server.close();
  }
});
