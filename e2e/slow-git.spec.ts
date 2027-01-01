import { execFileSync } from 'node:child_process';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';

/** On a busy computer, git can take seconds to start. */
test('a worktree keeps the shared specs when git is slow, and nothing is guessed when git does not answer', async () => {
  test.skip(process.platform === 'win32', 'The slow git is a shell script');
  test.setTimeout(180_000);
  const bin: Record<string, string> = {};
  const dashboard = await Dashboard.create(bin);
  try {
    const git = (folder: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', ...args], { cwd: join(dashboard.root, folder), stdio: 'pipe', encoding: 'utf8' });
    await mkdir(join(dashboard.root, 'repo'));
    git('repo', 'init');
    git('repo', 'commit', '--allow-empty', '-m', 'first');
    for (const name of ['slow', 'stuck']) git('repo', 'worktree', 'add', '-b', name, join(dashboard.root, name));

    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    await mkdir(join(dashboard.root, 'bin'));
    await writeFile(join(dashboard.root, 'bin', 'git'), `#!/bin/sh
case "$PWD" in
  */slow) sleep 6 ;;
  */stuck) exec sleep 60 ;;
esac
exec "${real}" "$@"
`);
    await chmod(join(dashboard.root, 'bin', 'git'), 0o755);
    bin.PATH = `${join(dashboard.root, 'bin')}${delimiter}${process.env.PATH}`;
    await dashboard.start();

    const add = (name: string) => fetch(`${dashboard.url}/api/projects/add`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectPath: join(dashboard.root, name) }),
    });
    const names = async () => ((await (await fetch(`${dashboard.url}/api/projects/list`)).json()) as { projectName: string }[]).map(({ projectName }) => projectName);
    expect((await add('slow')).status).toBe(200);
    // The name says whose specs it uses
    expect(await names()).toEqual(['repo · slow']);

    // The dashboard goes on meanwhile
    const answer = add('stuck');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const before = Date.now();
    await names();
    expect(Date.now() - before).toBeLessThan(2000);
    const reply = await answer;
    expect(reply.status).toBe(400);
    expect(((await reply.json()) as { error: string }).error).toContain('git did not answer within 30 seconds');
    expect(await names()).toEqual(['repo · slow']);

    // Over stdio, a client gives up on a server that does not connect, and shows only what a call answers
    const call = async (name: string) => {
      const client = new Client({ name: 'e2e', version: '1.0.0' });
      const start = Date.now();
      await client.connect(new StdioClientTransport({
        command: process.execPath, args: [join(import.meta.dirname, '..', 'dist', 'index.js'), join(dashboard.root, name)],
        env: { ...process.env, ...bin, SPEC_WORKFLOW_HOME: dashboard.home } as Record<string, string>, stderr: 'ignore',
      }));
      const connected = Date.now() - start;
      const result = await client.callTool({ name: 'spec-workflow-guide', arguments: {} }, { timeout: 50_000 }).then((answer) => JSON.stringify(answer), String);
      await client.close();
      return { connected, result };
    };
    const [slow, stuck] = await Promise.all([call('slow'), call('stuck')]);
    expect(Math.max(slow.connected, stuck.connected)).toBeLessThan(5000);
    expect(slow.result).not.toContain('could not start');
    expect(stuck.result).toContain('Spec Workflow could not start. git did not answer within 30 seconds');
    expect(await names()).toEqual(['repo · slow']);
  } finally {
    await dashboard.dispose();
  }
});
