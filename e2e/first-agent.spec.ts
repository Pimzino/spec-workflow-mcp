import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';
import { DIST } from './helpers/program';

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
      agents.push(spawn(process.execPath, [join(DIST, 'index.js'), join(dashboard.root, name)], {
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

test('removing a project does not hide a change in another one', async ({}, testInfo) => {
  const dashboard = await Dashboard.create();
  const seen: string[] = [];
  let socket: WebSocket | undefined;
  try {
    await mkdir(join(dashboard.root, 'kept', '.spec-workflow', 'specs'), { recursive: true });
    await dashboard.start();
    socket = new WebSocket(`${dashboard.url.replace('http', 'ws')}/ws?projectId=${await dashboard.addProject('kept')}`);
    let specs = 0;
    socket.onmessage = ({ data }) => (specs = (JSON.parse(data as string) as Message).data.specs?.length ?? specs);
    // The folders behind a link are closed one by one. That takes long enough to change something meanwhile
    await Promise.all(Array.from({ length: 300 }, (_, index) => mkdir(join(dashboard.root, 'removed', 'docs', `spec-${index}`), { recursive: true })));
    await mkdir(join(dashboard.root, 'removed', '.spec-workflow'), { recursive: true });
    await symlink(join(dashboard.root, 'removed', 'docs'), dashboard.path('removed', 'specs'), 'junction');
    for (let round = 1; round <= 3; round++) {
      const id = await dashboard.addProject('removed');
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const removed = fetch(`${dashboard.url}/api/projects/${id}`, { method: 'DELETE' });
      await new Promise((resolve) => setTimeout(resolve, 40));
      await dashboard.write('kept', `specs/spec-${round}/design.md`, '# Design');
      expect((await removed).ok).toBe(true);
      await expect.poll(() => specs, { timeout: 4000 }).toBe(round).then(() => seen.push('seen'), () => seen.push('MISSED'));
    }
    await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen));
    expect(seen).toEqual(Array(3).fill('seen'));
  } finally {
    socket?.close();
    await dashboard.dispose();
  }
});
