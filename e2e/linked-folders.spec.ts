import { execFileSync } from 'node:child_process';
import { mkdir, readdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Dashboard } from './helpers/dashboard';
import { expect, test as base } from './helpers/test';

interface Message { type: string; data: any }

/** An empty list of projects. Each test makes its own folders. */
const test = base.extend({
  dashboard: async ({}, use) => {
    const dashboard = await Dashboard.create();
    await dashboard.start();
    await use(dashboard);
    await dashboard.dispose();
  },
});

async function link(target: string, at: string): Promise<void> {
  await mkdir(target, { recursive: true });
  await mkdir(dirname(at), { recursive: true });
  await symlink(target, at, 'junction');
}

async function open(dashboard: Dashboard, name: string) {
  const id = await dashboard.addProject(name);
  const messages: Message[] = [];
  const socket = new WebSocket(`${dashboard.url.replace('http', 'ws')}/ws?projectId=${id}`);
  socket.onmessage = ({ data }) => messages.push(JSON.parse(data as string) as Message);
  await expect.poll(() => messages.some(({ type }) => type === 'initial')).toBe(true);
  const get = async (path: string) => {
    const reply = await fetch(`${dashboard.url}/api/projects/${id}${path}`);
    return { status: reply.status, body: (await reply.json()) as any };
  };
  const names = async (path: string) => ((await get(path)).body as { name: string }[]).map(({ name }) => name);
  return { id, messages, socket, get, names };
}

test('shows the folders of the project, not those that a link in it leads to', async ({ page, dashboard }, testInfo) => {
  const elsewhere = join(dashboard.root, 'elsewhere');
  await mkdir(join(elsewhere, 'notes'), { recursive: true });
  await writeFile(join(elsewhere, 'product.md'), '# Product');
  for (const folder of ['specs', 'archive/specs', 'steering']) await link(elsewhere, dashboard.path('linked', ...folder.split('/')));
  await dashboard.write('single', 'specs/own/design.md', '# Design');
  await link(join(elsewhere, 'notes'), dashboard.path('single', 'specs', 'notes'));

  const linked = await open(dashboard, 'linked');
  const single = await open(dashboard, 'single');
  const seen = {
    specs: await linked.names('/specs'),
    archived: await linked.names('/specs/archived'),
    spec: (await linked.get('/specs/notes')).status,
    steering: (await linked.get('/info')).body.steering,
    single: { specs: await single.names('/specs'), spec: (await single.get('/specs/notes')).status },
    updates: [] as Message[],
  };
  // A change there is no news of this project. The steering document of the other one shows that changes arrive
  await mkdir(join(elsewhere, 'notes', 'Implementation Logs'));
  await writeFile(join(elsewhere, 'notes', 'Implementation Logs', 'task-1.md'), '# Implementation Log: Task 1');
  await dashboard.write('single', 'specs/own/tasks.md', '- [ ] 1. First');
  await expect.poll(() => single.messages.some(({ type }) => type === 'task-status-update')).toBe(true);
  await page.waitForTimeout(1000);
  seen.updates = linked.messages.filter((message) => JSON.stringify(message).includes('notes'));
  await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen, null, 1));
  linked.socket.close();
  single.socket.close();

  expect(seen).toEqual({
    specs: [], archived: [], spec: 404,
    steering: { exists: false, documents: { product: false, tech: false, structure: false } },
    single: { specs: ['own'], spec: 404 },
    updates: [],
  });
  expect(dashboard.log).toContain(`Skipping ${dashboard.path('linked', 'specs')}: `);
  await page.goto(`/specs?project=${linked.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Notes')).toHaveCount(0);
});

test('restoring a spec changes nothing outside the project', async ({ dashboard }) => {
  const elsewhere = join(dashboard.root, 'elsewhere');
  await mkdir(join(elsewhere, 'login', 'empty'), { recursive: true });
  await link(elsewhere, dashboard.path('linked', 'specs'));
  await dashboard.write('linked', 'archive/specs/login/design.md', '# Design');
  const id = await dashboard.addProject('linked');
  const reply = await fetch(`${dashboard.url}/api/projects/${id}/specs/login/unarchive`, { method: 'POST' });
  expect(reply.ok).toBe(false);
  expect(await readdir(elsewhere, { recursive: true })).toEqual(['login', join('login', 'empty')]);
  expect(await dashboard.exists('linked', 'archive/specs/login/design.md')).toBe(true);
});

const SHARED: Record<string, (dashboard: Dashboard) => Promise<string>> = {
  'folders that are links inside the project': async (dashboard) => {
    for (const folder of ['specs', 'archive', 'steering']) await link(join(dashboard.root, 'shop', 'docs', folder), dashboard.path('shop', folder));
    return dashboard.path('shop');
  },
  'a .spec-workflow that is a link to a shared folder': async (dashboard) => {
    await link(join(dashboard.root, 'team'), dashboard.path('shop'));
    return join(dashboard.root, 'team');
  },
  'a git worktree that shares the specs of the main checkout': async (dashboard) => {
    const main = join(dashboard.root, 'main');
    await mkdir(main);
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', ...args], { cwd: main });
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'Start');
    git('worktree', 'add', '-q', join(dashboard.root, 'shop'));
    return dashboard.path('main');
  },
};
for (const [name, prepare] of Object.entries(SHARED)) {
  test(`works with ${name}`, async ({ dashboard }) => {
    const folder = await prepare(dashboard);
    const write = async (file: string, content: string) => {
      await mkdir(dirname(join(folder, file)), { recursive: true });
      await writeFile(join(folder, file), content);
    };
    await write('specs/login/design.md', '# Design');
    await write('archive/specs/old/design.md', '# Design');
    await write('steering/product.md', '# Product');
    const { messages, socket, get, names } = await open(dashboard, 'shop');
    expect(await names('/specs')).toEqual(['login']);
    expect(await names('/specs/archived')).toEqual(['old']);
    expect((await get('/info')).body.steering).toMatchObject({ exists: true, documents: { product: true, tech: false } });
    await write('specs/login/tasks.md', '- [ ] 1. First');
    await expect.poll(() => messages.some(({ type, data }) => type === 'task-status-update' && data.specName === 'login')).toBe(true);
    await write('steering/tech.md', '# Tech');
    await expect.poll(() => messages.some(({ type, data }) => type === 'steering-update' && data.documents.tech)).toBe(true);
    expect((await fetch(`${dashboard.url}/api/projects/${await dashboard.addProject('shop')}/specs/old/unarchive`, { method: 'POST' })).ok).toBe(true);
    expect(await names('/specs')).toEqual(['login', 'old']);
    socket.close();
  });
}
