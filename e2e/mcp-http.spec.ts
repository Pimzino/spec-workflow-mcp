import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client, StreamableHTTPClientTransport, type VersionNegotiationMode } from '@modelcontextprotocol/client';
import { Dashboard } from './helpers/dashboard';
import { expect, test as base } from './helpers/test';

type Call = { isError: boolean; success: boolean; message: string; data?: any; projectContext?: { projectPath: string; workflowRoot: string } };

/** An agent with one connection. Every call and answer goes into a file next to the test results. */
class Agent {
  readonly transcript: object[] = [];
  private constructor(readonly client: Client) {}

  static async connect(url: string, mode: VersionNegotiationMode = 'auto'): Promise<Agent> {
    const client = new Client({ name: 'e2e', version: '1.0.0' }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
    return new Agent(client);
  }

  async call(name: string, args: Record<string, unknown>): Promise<Call> {
    const { content, isError } = await this.client.callTool({ name, arguments: args });
    const answer = { isError: Boolean(isError), ...JSON.parse((content as { text: string }[])[0].text) };
    this.transcript.push({ call: name, args, answer: { isError: answer.isError, message: answer.message, projectContext: answer.projectContext } });
    return answer;
  }
}

const test = base.extend<{ env: Record<string, string>; args: string[]; agent: Agent }>({
  env: [{}, { option: true }],
  args: [[], { option: true }],
  dashboard: async ({ env, args }, use) => {
    const dashboard = await Dashboard.create(env, args);
    await dashboard.start();
    await use(dashboard);
    await dashboard.dispose();
  },
  agent: async ({ dashboard }, use, testInfo) => {
    const agent = await Agent.connect(dashboard.url);
    await use(agent);
    await agent.client.close();
    await mkdir(testInfo.outputDir, { recursive: true });
    await writeFile(testInfo.outputPath('transcript.json'), JSON.stringify(agent.transcript, null, 2));
  },
});

const document = '.spec-workflow/specs/login/requirements.md';
const review = (projectPath: string) => ({
  projectPath, action: 'request', title: 'Login requirements', filePath: document, type: 'document', category: 'spec', categoryName: 'login',
});
const log = (projectPath: string, summary: string) => ({
  projectPath, specName: 'login', taskId: '1', summary, filesModified: [], filesCreated: ['a.ts'], statistics: { linesAdded: 1, linesRemoved: 0 }, artifacts: {},
});

async function writeLogin(dashboard: Dashboard, project: string) {
  await dashboard.write(project, 'specs/login/requirements.md', `# Login of ${project}\n`);
  await dashboard.write(project, 'specs/login/tasks.md', '# Tasks\n\n- [-] 1. Build it\n  - File: a.ts\n');
}

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', ...args], { cwd, stdio: 'pipe' });

/** A repository with a subfolder, and a worktree next to it. */
async function createRepository(root: string) {
  const [main, worktree] = [join(root, 'main repo'), join(root, 'worktree')];
  await mkdir(join(main, 'packages', 'api'), { recursive: true });
  git(main, 'init', '-q');
  git(main, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(main, 'worktree', 'add', '-q', worktree);
  return { main, worktree, subfolder: join(main, 'packages', 'api') };
}

const list = async (dashboard: Dashboard) =>
  (await (await fetch(`${dashboard.url}/api/projects/list`)).json()) as { projectId: string; projectName: string; projectPath: string; instances: unknown[] }[];

test('one connection serves two projects, and each keeps its own reviews and logs', async ({ page, dashboard, agent }, testInfo) => {
  for (const project of ['shop', 'my blog']) await writeLogin(dashboard, project);
  const [shop, blog] = ['shop', 'my blog'].map((name) => join(dashboard.root, name));
  await page.goto('/');
  await expect(page.getByText(`${dashboard.url}/mcp`)).toBeVisible();

  const { tools } = await agent.client.listTools();
  expect(tools).toHaveLength(5);
  for (const tool of tools) expect(tool.inputSchema.required, tool.name).toContain('projectPath');
  const { prompts } = await agent.client.listPrompts();
  expect(prompts).toHaveLength(7);
  for (const prompt of prompts) expect(prompt.arguments![0], prompt.name).toMatchObject({ name: 'projectPath', required: true });

  const forShop = await agent.call('approvals', review(shop));
  const forBlog = await agent.call('approvals', review(blog));
  expect(forShop.data.dashboardUrl).toBe(`${dashboard.url}/approvals?id=${forShop.data.approvalId}`);
  expect((await agent.call('log-implementation', log(blog, 'Built for the blog'))).success).toBe(true);
  expect((await dashboard.approval('shop', 'login')).id).toBe(forShop.data.approvalId);
  expect((await dashboard.approval('my blog', 'login')).id).toBe(forBlog.data.approvalId);
  expect(await dashboard.exists('shop', 'specs/login/Implementation Logs')).toBe(false);
  const [logFile] = await readdir(dashboard.path('my blog', 'specs', 'login', 'Implementation Logs'));
  expect(await dashboard.read('my blog', `specs/login/Implementation Logs/${logFile}`)).toContain('Built for the blog');
  for (const [path, name] of [[shop, 'shop'], [blog, 'my blog']]) {
    const guide = await agent.call('spec-workflow-guide', { projectPath: path });
    expect(guide.data.guide).toContain(`${path}/.spec-workflow`);
    const { messages } = await agent.client.getPrompt({ name: 'implement-task', arguments: { projectPath: path, specName: 'login' } });
    expect((messages[0].content as { text: string }).text).toContain(`- Project: ${path}\n`);
    expect(await dashboard.exists(name, 'templates/design-template.md')).toBe(true);
  }

  // Both are there by themselves, and a person decides about one of them
  await page.goto('/projects');
  await expect(page.getByText('Connected (1 agent)').filter({ visible: true })).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('projects.png') });
  await page.getByRole('button', { name: 'shop', exact: true }).click();
  await page.goto('/reviews');
  await page.getByRole('row').getByRole('link', { name: 'Login requirements' }).click();
  await expect(page.locator('.doc h1')).toHaveText('Login of shop');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved: Login requirements')).toBeVisible();
  await expect(page.getByText('No agent is connected')).toHaveCount(0);
  const status = async (projectPath: string, { data }: Call) => (await agent.call('approvals', { projectPath, action: 'status', approvalId: data.approvalId })).data?.status;
  expect(await status(shop, forShop)).toBe('approved');
  expect(await status(blog, forBlog)).toBe('pending');
  // The ID of one project means nothing in the other
  expect(await status(blog, forShop)).toBeUndefined();
});

test('a call without a usable folder explains itself and creates nothing', async ({ dashboard, agent }) => {
  await mkdir(join(dashboard.root, 'empty'));
  await writeFile(join(dashboard.root, 'file'), '');
  const before = await readdir(dashboard.root, { recursive: true });
  const cases: [Record<string, unknown>, RegExp][] = [
    [{}, /must have required property 'projectPath'/],
    [{ projectPath: null }, /projectPath must be string/],
    [{ projectPath: '' }, /must be an absolute path/],
    [{ projectPath: 'empty' }, /must be an absolute path, but this is not one: "empty"/],
    [{ projectPath: '~/project' }, /must be an absolute path/],
    [{ projectPath: join(dashboard.root, 'missing') }, /does not exist/],
    [{ projectPath: join(dashboard.root, 'file') }, /not a directory/],
    [{ projectPath: '/usr/local' }, /system directory not allowed/],
  ];
  for (const [args, message] of cases) {
    for (const tool of ['spec-workflow-guide', 'steering-guide', 'spec-status', 'approvals', 'log-implementation']) {
      const answer = await agent.call(tool, { ...review(''), ...log('', 'x'), projectPath: undefined, ...args });
      expect(answer.isError, tool).toBe(true);
      expect(answer.message).toMatch(message);
    }
  }
  await expect(agent.client.getPrompt({ name: 'inject-steering-guide' })).rejects.toThrow('Missing required arguments for prompt inject-steering-guide: projectPath');
  await expect(agent.client.getPrompt({ name: 'inject-steering-guide', arguments: { projectPath: 'empty' } })).rejects.toThrow('must be an absolute path');
  // The folder is fine, but the call is not
  expect((await agent.call('spec-status', { projectPath: join(dashboard.root, 'empty') })).message).toContain("'specName'");
  expect(await readdir(dashboard.root, { recursive: true })).toEqual(before);
  expect(await list(dashboard)).toEqual([]);
});

test('a folder that was deleted while the dashboard runs comes back with the next call', async ({ dashboard, agent }) => {
  await mkdir(join(dashboard.root, 'shop'));
  const call = () => agent.call('spec-workflow-guide', { projectPath: join(dashboard.root, 'shop') });
  await call();
  await rm(dashboard.path('shop'), { recursive: true });
  expect((await call()).success).toBe(true);
  expect(await dashboard.exists('shop', 'templates/design-template.md')).toBe(true);
});

test('a review can only be about a document in specs or steering', async ({ dashboard, agent }) => {
  const home = join(dashboard.root, 'home');
  await writeLogin(dashboard, 'home');
  await mkdir(join(home, '.ssh'));
  await writeFile(join(home, '.ssh', 'key'), 'secret');
  await symlink(join(home, '.ssh', 'key'), dashboard.path('home', 'specs', 'login', 'design.md'));
  await dashboard.write('home', 'notes.md', '# Notes');
  await dashboard.write('home', 'steering/tech.md', '# Tech');
  for (const filePath of ['.spec-workflow/notes.md', '.spec-workflow/templates/design-template.md', '.ssh/key', join(home, '.ssh', 'key'), '.ssh/new', '.spec-workflow/specs/login/design.md']) {
    expect((await agent.call('approvals', { ...review(home), filePath })).message, filePath).toContain('must name a document in .spec-workflow/specs or .spec-workflow/steering');
  }
  expect((await agent.call('approvals', review(home))).success).toBe(true);
  const steering = { ...review(home), category: 'steering', categoryName: 'steering', filePath: '.spec-workflow/steering/tech.md' };
  expect((await agent.call('approvals', steering)).success).toBe(true);

  // The same with a shared .spec-workflow
  await dashboard.write('team', 'specs/login/requirements.md', '# Login of the team');
  await mkdir(join(dashboard.root, 'shared'));
  await symlink(dashboard.path('team'), dashboard.path('shared'), 'junction');
  await dashboard.write('team', 'notes.md', '# Notes');
  const shared = join(dashboard.root, 'shared');
  expect((await agent.call('approvals', { ...review(shared), filePath: '.spec-workflow/notes.md' })).message).toContain('must name a document in');
  expect((await agent.call('approvals', review(shared))).success).toBe(true);
});

test('an approval id names a review that is open, not a path to another file', async ({ dashboard, agent }) => {
  await writeLogin(dashboard, 'shop');
  const projectPath = join(dashboard.root, 'shop');
  const { data } = await agent.call('approvals', review(projectPath));
  const approval = { ...(await dashboard.approval('shop', 'login')), id: 'old', status: 'approved' };
  await dashboard.write('shop', 'archive/approvals/login/old.json', JSON.stringify(approval));
  for (const action of ['status', 'delete']) {
    expect((await agent.call('approvals', { projectPath, action, approvalId: '../../archive/approvals/login/old' })).message).toContain('not found');
  }
  expect(await dashboard.exists('shop', 'archive/approvals/login/old.json')).toBe(true);
  expect((await agent.call('approvals', { projectPath, action: 'status', approvalId: data.approvalId })).data.status).toBe('pending');
});

test('a worktree and a subfolder use the specs of the main checkout', async ({ dashboard, agent }) => {
  const { main, worktree, subfolder } = await createRepository(dashboard.root);
  await writeLogin(dashboard, 'main repo');
  const { data } = await agent.call('approvals', review(worktree));
  expect((await dashboard.approval('main repo', 'login')).id).toBe(data.approvalId);
  for (const path of [main, worktree, subfolder]) {
    expect((await agent.call('spec-status', { projectPath: path, specName: 'login' })).projectContext!.workflowRoot).toBe(`${main}/.spec-workflow`);
  }
  expect(await readdir(worktree)).toEqual(['.git']);
  expect(await readdir(subfolder)).toEqual([]);
  expect(Object.fromEntries((await list(dashboard)).map(({ projectName, projectPath }) => [projectName, projectPath]))).toEqual({ 'main repo': main, 'main repo · worktree': worktree });
});

test.describe('with --no-shared-worktree-specs', () => {
  test.use({ args: ['--no-shared-worktree-specs'] });
  test('a worktree has its own specs', async ({ dashboard, agent }) => {
    const { main, worktree } = await createRepository(dashboard.root);
    for (const path of [main, worktree]) {
      expect((await agent.call('spec-workflow-guide', { projectPath: path })).data.guide).toContain(`\`${path}/.spec-workflow\``);
    }
    expect((await list(dashboard)).map(({ projectName }) => projectName).sort()).toEqual(['main repo', 'worktree']);
  });
});

for (const HOST of ['/Users/dev/projects', 'C:\\Users\\dev\\projects']) {
  test(`in a container, paths of the host work, also in a worktree: ${HOST}`, async ({}, testInfo) => {
    const onHost = (path: string) => (HOST.startsWith('C:') ? `${HOST}\\${path.replaceAll('/', '\\')}` : `${HOST}/${path}`);
    // git and the server write every path with /
    const forGit = HOST.replaceAll('\\', '/');
    const dashboard = await Dashboard.create({ SPEC_WORKFLOW_HOST_PATH_PREFIX: HOST });
    const { main, worktree } = await createRepository(dashboard.root);
    // git on the host has written the paths of the host
    for (const file of [join(worktree, '.git'), join(main, '.git', 'worktrees', 'worktree', 'gitdir')]) {
      await writeFile(file, (await readFile(file, 'utf8')).replace(dashboard.root, forGit));
    }
    await writeLogin(dashboard, 'main repo');
    dashboard.env.SPEC_WORKFLOW_CONTAINER_PATH_PREFIX = dashboard.root;
    await dashboard.start();
    const agent = await Agent.connect(dashboard.url);
    try {
      const answer = await agent.call('approvals', review(onHost('worktree')));
      expect(answer.projectContext).toMatchObject({ workflowRoot: `${forGit}/main repo/.spec-workflow` });
      expect((await dashboard.approval('main repo', 'login')).id).toBe(answer.data.approvalId);
      expect((await agent.call('spec-status', { projectPath: onHost('main repo/packages/api'), specName: 'login' })).success).toBe(true);
      expect(Object.fromEntries((await list(dashboard)).map(({ projectName, projectPath }) => [projectName, projectPath]))).toEqual({ 'main repo': onHost('main repo'), 'main repo · worktree': onHost('worktree') });
      expect(await readdir(worktree)).toEqual(['.git']);

      await writeFile(join(worktree, '.git'), 'gitdir: /elsewhere/repo/.git/worktrees/worktree\n');
      expect((await agent.call('spec-status', { projectPath: onHost('worktree'), specName: 'login' })).message).toContain('must be inside HOST_PROJECT_ROOT');
      await writeFile(testInfo.outputPath('transcript.json'), JSON.stringify(agent.transcript, null, 2));
    } finally {
      await agent.client.close();
      await dashboard.dispose();
    }
  });
}

test.describe('an agent that stops calling', () => {
  test.use({ env: { NODE_OPTIONS: `--import=${pathToFileURL(join(import.meta.dirname, 'helpers', 'skip-time.mjs'))}` } });
  test('is no longer connected after ten minutes, until it calls again', async ({ page, dashboard, agent }) => {
    await mkdir(join(dashboard.root, 'shop'));
    const call = () => agent.call('spec-workflow-guide', { projectPath: join(dashboard.root, 'shop') });
    await call();
    await page.goto('/projects');
    await expect(page.getByText('Connected (1 agent)').filter({ visible: true })).toBeVisible();
    dashboard.signal('SIGUSR2');
    await expect(page.getByText('No agent connected').filter({ visible: true })).toBeVisible();
    await call();
    await expect(page.getByText('Connected (1 agent)').filter({ visible: true })).toBeVisible();
  });
});

test.describe('with the rate limit', () => {
  test.use({ env: { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'true' } });
  test('busy agents block neither each other nor the page', async ({ dashboard, agent }) => {
    await mkdir(join(dashboard.root, 'shop'));
    const other = await Agent.connect(dashboard.url, 'legacy');
    for (let round = 0; round < 80; round++) {
      const calls = [agent, other].map((client) => client.call('spec-workflow-guide', { projectPath: join(dashboard.root, 'shop') }));
      for (const { success } of await Promise.all(calls)) expect(success).toBe(true);
    }
    await other.client.close();
    const replies = await Promise.all(Array.from({ length: 125 }, () => fetch(`${dashboard.url}/api/projects/list`)));
    expect(replies.filter(({ status }) => status === 429).length).toBeGreaterThan(0);
    expect(replies.filter(({ ok }) => ok).length).toBeGreaterThan(100);
    expect((await agent.call('spec-workflow-guide', { projectPath: join(dashboard.root, 'shop') })).success).toBe(true);
  });
});

test('other websites cannot call it', async ({ dashboard }) => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const send = (headers: Record<string, string>) =>
    fetch(`${dashboard.url}/mcp`, { method: 'POST', body, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } });
  expect((await send({})).status).toBe(200);
  expect((await send({ origin: 'https://evil.example' })).status).toBe(403);
  expect((await send({ 'content-type': 'text/plain' })).status).toBe(415);
});
