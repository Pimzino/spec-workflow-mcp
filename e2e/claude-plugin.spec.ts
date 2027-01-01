import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Dashboard } from './helpers/dashboard';
import { expect, test } from './helpers/test';

const MARKETPLACE = join(import.meta.dirname, '..');
const PLUGIN = 'spec-workflow@spec-workflow-mcp-marketplace';

test('the plugin connects Claude Code to the running dashboard', async ({}, testInfo) => {
  const { CLAUDE_PATH } = process.env;
  test.skip(!CLAUDE_PATH, 'Set CLAUDE_PATH to the full path of Claude Code');
  const dashboard = await Dashboard.create();
  await dashboard.start();
  const { port } = new URL(dashboard.url);
  const config = await mkdtemp(join(tmpdir(), 'claude-config-'));
  // Nothing else from this terminal, so your own configuration stays as it is
  const env = { PATH: process.env.PATH, HOME: config, CLAUDE_CONFIG_DIR: config };
  const transcript: string[] = [];
  const claude = (...args: string[]) => {
    const output = execFileSync(CLAUDE_PATH!, args, { env, cwd: config, encoding: 'utf8' });
    transcript.push(`$ claude ${args.join(' ')}\n${output}`);
    return output;
  };

  expect(claude('plugin', 'validate', MARKETPLACE)).toContain('Validation passed');
  claude('plugin', 'marketplace', 'add', MARKETPLACE);
  claude('plugin', 'install', PLUGIN, '--config', `port=${port}`);
  expect(claude('mcp', 'list')).toContain(`http://127.0.0.1:${port}/mcp (HTTP) - ✔ Connected`);

  await testInfo.attach('transcript.txt', { body: transcript.join('\n'), contentType: 'text/plain' });
  await dashboard.dispose();
  await rm(config, { recursive: true });
});
