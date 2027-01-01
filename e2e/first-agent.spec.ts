import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';

interface Message { type: string; data: any }

/**
 * A project that is added by hand has no folders yet. The first agent creates them one by one, while the dashboard watches.
 * Whether a folder was missed depends on the moment, so this takes several projects. It needs no browser: CI runs it on
 * every system, because only macOS loses events.
 */
test('open pages learn of every change after the first agent of a project has started', async ({}, testInfo) => {
  const dashboard = await Dashboard.create();
  const agents: ChildProcess[] = [];
  const sockets: WebSocket[] = [];
  const seen: Record<string, string[]> = {};
  try {
    await dashboard.start();
    const projects = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
      const name = `project-${index}`;
      await mkdir(join(dashboard.root, name));
      const socket = new WebSocket(`${dashboard.url.replace('http', 'ws')}/ws?projectId=${await dashboard.addProject(name)}`);
      sockets.push(socket);
      const messages: Message[] = [];
      socket.onmessage = ({ data }) => messages.push(JSON.parse(data as string) as Message);
      await expect.poll(() => messages.some(({ type }) => type === 'initial')).toBe(true);
      return { name, messages };
    }));
    for (const { name } of projects) {
      agents.push(spawn(process.execPath, [join(import.meta.dirname, '..', 'dist', 'index.js'), join(dashboard.root, name)], {
        env: { ...process.env, SPEC_WORKFLOW_HOME: dashboard.home }, stdio: ['pipe', 'ignore', 'ignore'],
      }));
    }

    await Promise.all(projects.map(async ({ name, messages }) => {
      seen[name] = [];
      await expect.poll(() => dashboard.exists(name, 'user-templates/README.md'), { timeout: 20_000 }).toBe(true);
      const learns = async (what: string, change: () => Promise<unknown>, type: string, matches: (data: any) => boolean) => {
        // Every change sends the whole state a moment later, which would hide that another folder is not watched
        await new Promise((resolve) => setTimeout(resolve, 1000));
        messages.length = 0;
        await change();
        const learned = () => messages.some((message) => message.type === type && matches(message.data));
        await expect.poll(learned).toBe(true).catch(() => undefined);
        seen[name].push(`${what}: ${learned() ? 'seen' : 'MISSED'}`);
      };
      await dashboard.write(name, 'steering/product.md', '# Product');
      await expect.poll(() => messages.some(({ type, data }) => type === 'steering-update' && data.documents.product)).toBe(true).then(() => seen[name].push('at once: seen'), () => seen[name].push('at once: MISSED'));
      await learns('steering', () => dashboard.write(name, 'steering/tech.md', '# Tech'), 'steering-update', ({ documents }) => documents.tech);
      await learns('review', () => dashboard.requestApproval(name, { spec: 'demo', doc: 'design', title: 'Design', hoursAgo: 0 }), 'approval-update', ({ length }) => length === 1);
      await learns('spec', () => dashboard.write(name, 'specs/demo/design.md', '# Design'), 'spec-update', ({ specs }) => specs.length === 1);
    }));
    await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen, null, 1));
    expect(Object.values(seen)).toEqual(projects.map(() => ['at once: seen', 'steering: seen', 'review: seen', 'spec: seen']));
  } finally {
    sockets.forEach((socket) => socket.close());
    await Promise.all(agents.map((agent) => new Promise((resolve) => agent.once('exit', resolve).kill())));
    await dashboard.dispose();
  }
});
