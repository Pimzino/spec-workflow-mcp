import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readdir, rename, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Dashboard } from './helpers/dashboard';
import { connect } from './helpers/login';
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
  const tasksSeen = (name: string) => expect.poll(() => messages.some(({ type, data }) =>
    ['initial', 'spec-update'].includes(type) && data.specs.some((spec: any) => spec.name === name && spec.phases.tasks.exists))).toBe(true);
  const names = async (path: string) => ((await get(path)).body as { name: string }[]).map(({ name }) => name);
  return { id, messages, socket, get, names, tasksSeen };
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
  // A change in the project arrives, one in the other folder does not
  await mkdir(join(elsewhere, 'notes', 'Implementation Logs'));
  await writeFile(join(elsewhere, 'notes', 'Implementation Logs', 'task-1.md'), '# Implementation Log: Task 1');
  await dashboard.write('single', 'specs/own/tasks.md', '- [ ] 1. First');
  await single.tasksSeen('own');
  await page.waitForTimeout(1000);
  seen.updates = [...linked.messages, ...single.messages].filter((message) => JSON.stringify(message).includes('notes'));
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

test('goes on with the folders of the project when one of them becomes a link', async ({ page, dashboard }, testInfo) => {
  const elsewhere = join(dashboard.root, 'elsewhere');
  for (const name of ['notes', 'plans']) {
    await mkdir(join(elsewhere, name, 'Implementation Logs'), { recursive: true });
    await writeFile(join(elsewhere, name, 'Implementation Logs', 'task-1.md'), '# Implementation Log: Task 1');
    await writeFile(join(elsewhere, name, 'design.md'), '# Design');
  }
  const wholes = ['whole-1', 'whole-2', 'whole-3', 'whole-4'];
  for (const name of wholes) await dashboard.write(name, 'specs/own/design.md', '# Design');
  for (const name of ['own', 'moved']) await dashboard.write('part', `specs/${name}/design.md`, '# Design');
  const whole = await Promise.all(wholes.map((name) => open(dashboard, name)));
  const part = await open(dashboard, 'part');
  await page.waitForTimeout(3000); // The dashboard looks at its folders every 2 seconds

  for (const name of wholes) {
    await rename(dashboard.path(name, 'specs'), dashboard.path(name, 'before'));
    await link(elsewhere, dashboard.path(name, 'specs'));
    await page.waitForTimeout(500); // So that the folders change at different moments between two looks
  }
  await rename(dashboard.path('part', 'specs', 'moved'), dashboard.path('part', 'before'));
  await link(join(elsewhere, 'plans'), dashboard.path('part', 'specs', 'moved'));
  for (const name of wholes) await expect.poll(() => dashboard.log).toContain(`Skipping ${dashboard.path(name, 'specs')}: `);
  await page.waitForTimeout(2000);
  part.messages.length = 0;
  await writeFile(join(elsewhere, 'plans', 'Implementation Logs', 'task-2.md'), '# Implementation Log: Task 2');
  await dashboard.write('part', 'specs/own/tasks.md', '- [ ] 1. First');
  await part.tasksSeen('own');
  await page.waitForTimeout(1000);
  const seen = {
    whole: whole.flatMap(({ messages }) => messages).filter((message) => /notes|plans/.test(JSON.stringify(message))),
    part: part.messages.filter((message) => JSON.stringify(message).includes('moved')),
    specs: [await whole[0]!.names('/specs'), await part.names('/specs')],
  };
  await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen, null, 1));
  for (const { socket } of whole) socket.close();
  part.socket.close();
  expect(seen).toEqual({ whole: [], part: [], specs: [[], ['own']] });
});

test('answers the same for every name when the folders are links to another place', async ({ dashboard }, testInfo) => {
  const elsewhere = join(dashboard.root, 'elsewhere');
  await mkdir(join(elsewhere, 'first'), { recursive: true });
  const approval = { id: 'first', title: 'First', filePath: '.spec-workflow/specs/first/design.md', type: 'document', status: 'pending', createdAt: new Date().toISOString(), category: 'spec', categoryName: 'first' };
  for (const [file, text] of [['design.md', '# Design'], ['tasks.md', '- [ ] 1. First'], ['first.json', JSON.stringify(approval)]]) await writeFile(join(elsewhere, 'first', file!), text!);
  await writeFile(join(elsewhere, 'first.txt'), '');
  for (const folder of ['specs', 'archive/specs', 'archive/approvals', 'steering', 'approvals']) await link(elsewhere, dashboard.path('linked', ...folder.split('/')));
  for (const [name, target] of [['first', join(elsewhere, 'first')], ['other', join(elsewhere, 'none')]]) {
    await dashboard.write('inner', `specs/${name}/tasks.md`, '- [ ] 1. First');
    await symlink(target!, dashboard.path('inner', 'specs', name!, 'Implementation Logs'), 'junction');
    await mkdir(dashboard.path('inner', 'approvals'), { recursive: true });
    await symlink(target!, dashboard.path('inner', 'approvals', name!), 'junction');
  }
  const id = await dashboard.addProject('linked');
  const ask = async (method: string, path: string, body?: object) => {
    const reply = await fetch(`${dashboard.url}/api/projects/${id}${path}`, { method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    return `${reply.status} ${await reply.text()}`;
  };
  const agent = await connect(dashboard.url);
  const projectPath = join(dashboard.root, 'linked');
  const log = async (project: string, name: string) => JSON.stringify(await agent.callTool({ name: 'log-implementation', arguments: {
    projectPath: join(dashboard.root, project), specName: name, taskId: '1', summary: 'Done', filesModified: [], filesCreated: [], statistics: { linesAdded: 1, linesRemoved: 0 }, artifacts: {},
  } }));
  const requests: Record<string, (name: string) => Promise<string>> = {
    progress: (name) => ask('GET', `/specs/${name}/tasks/progress`),
    save: (name) => ask('PUT', `/specs/${name}/design`, { content: '# New' }),
    task: (name) => ask('PUT', `/specs/${name}/tasks/1/status`, { status: 'completed' }),
    archive: (name) => ask('POST', `/specs/${name}/archive`),
    restore: (name) => ask('POST', `/specs/${name}/unarchive`),
    approve: (name) => ask('POST', `/approvals/${name}/approve`, {}),
    approveAll: (name) => ask('POST', '/approvals/batch/approve', { ids: [name] }),
    undo: (name) => ask('POST', '/approvals/batch/undo', { decisions: { [name]: 'x' } }),
    log: (name) => log('linked', name),
    logInner: (name) => log('inner', name),
    request: async (name) => JSON.stringify(await agent.callTool({ name: 'approvals', arguments: {
      projectPath: join(dashboard.root, 'inner'), action: 'request', title: 'Tasks', filePath: `.spec-workflow/specs/${name}/tasks.md`, type: 'document', category: 'spec', categoryName: name,
    } })),
    refresh: async (name) => JSON.stringify(await agent.getPrompt({ name: 'refresh-tasks', arguments: { projectPath, specName: name } })),
  };
  const answers: Record<string, string[]> = {};
  for (const [name, request] of Object.entries(requests)) answers[name] = [await request('first'), (await request('other')).replaceAll('other', 'first')];
  // The name of a file, and one below a file
  for (const [name, request] of Object.entries(requests).filter(([name]) => !['logInner', 'request'].includes(name))) answers[`${name} of a file`] = [await request('first.txt'), (await request('other.txt')).replaceAll('other', 'first')];
  for (const name of ['log', 'refresh']) answers[`${name} below a file`] = [await requests[name]!('first/design.md'), (await requests[name]!('first/none')).replaceAll('first/none', 'first/design.md')];
  await mkdir(join(elsewhere, 'locked'), { mode: 0 });
  answers['progress of a locked folder'] = [await requests.progress!('locked'), (await requests.progress!('other')).replaceAll('other', 'locked')];
  await agent.close();
  await chmod(join(elsewhere, 'locked'), 0o700); // So that it can be deleted
  await writeFile(testInfo.outputPath('answers.json'), JSON.stringify(answers, null, 1));
  for (const [name, [first, other]] of Object.entries(answers)) expect.soft(first, name).toBe(other);
  expect(Object.values(answers).slice(0, 8).map(([first]) => first!.slice(0, 3))).toEqual(['404', '404', '404', '400', '400', '404', '200', '200']);
  expect(answers.refresh![0]).toContain('tasks.md exists: No');
  expect(answers.log![0]).toContain('tasks.md was not found, or it cannot be read');
  for (const name of ['logInner', 'request']) expect(answers[name]![0]).toContain('Not found in the project');
});

test('archives a spec under its own name when the archive of reviews is a link to another place', async ({ dashboard }) => {
  await mkdir(join(dashboard.root, 'elsewhere', 'login'), { recursive: true });
  await link(join(dashboard.root, 'elsewhere'), dashboard.path('linked', 'archive', 'approvals'));
  await dashboard.write('linked', 'specs/login/design.md', '# Design');
  const id = await dashboard.addProject('linked');
  const reply = await fetch(`${dashboard.url}/api/projects/${id}/specs/login/archive`, { method: 'POST' });
  expect(await reply.json()).toMatchObject({ success: true, archivedName: 'login' });
});

test('says why a spec cannot be restored when the folder for it is a link to another place', async ({ dashboard }) => {
  const elsewhere = join(dashboard.root, 'elsewhere');
  await mkdir(join(elsewhere, 'login', 'empty'), { recursive: true });
  await link(elsewhere, dashboard.path('linked', 'specs'));
  await mkdir(dashboard.path('unfinished'), { recursive: true });
  await symlink(join(dashboard.root, 'none'), dashboard.path('unfinished', 'specs'), 'junction');
  for (const project of ['linked', 'unfinished']) {
    await dashboard.write(project, 'archive/specs/login/design.md', '# Design');
    const id = await dashboard.addProject(project);
    const reply = await fetch(`${dashboard.url}/api/projects/${id}/specs/login/unarchive`, { method: 'POST' });
    expect([reply.status, await reply.json()]).toEqual([400, { error: "Spec 'login' cannot be restored, because the folder of the active specs is missing or outside the project." }]);
    expect(await dashboard.exists(project, 'archive/specs/login/design.md')).toBe(true);
  }
  expect(await readdir(elsewhere, { recursive: true })).toEqual(['login', join('login', 'empty')]);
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
    const { messages, socket, get, names, tasksSeen } = await open(dashboard, 'shop');
    expect(await names('/specs')).toEqual(['login']);
    expect(await names('/specs/archived')).toEqual(['old']);
    expect((await get('/info')).body.steering).toMatchObject({ exists: true, documents: { product: true, tech: false } });
    await write('specs/login/tasks.md', '- [ ] 1. First');
    await tasksSeen('login');
    await write('steering/tech.md', '# Tech');
    await expect.poll(() => messages.some(({ type, data }) => type === 'steering-update' && data.documents.tech)).toBe(true);
    expect((await fetch(`${dashboard.url}/api/projects/${await dashboard.addProject('shop')}/specs/old/unarchive`, { method: 'POST' })).ok).toBe(true);
    expect(await names('/specs')).toEqual(['login', 'old']);
    socket.close();
  });
}
