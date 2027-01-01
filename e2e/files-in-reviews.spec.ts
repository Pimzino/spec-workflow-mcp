import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { DIST } from './helpers/program';
import { expect, test } from './helpers/test';

const SECRET = 'TOKEN=not-for-reviews';
const REFUSED = 'This file cannot be reviewed, because its name starts with a dot';
const TOOL_SETTINGS = ['.cursor/mcp.json', '.vscode/mcp.json', '.claude/settings.local.json'];
const SHOWN = ['src/a.ts', '.github/workflows/ci.yml', '.vscode/settings.json', '.claude/settings.json', '.cursor/rules/style.mdc', 'docs/mcp.json'];
test.use({ allowErrors: [/404|415/] });

test('a review shows source code, but no dotfile, nothing in .git and no settings of AI tools that can hold keys', async ({ page, dashboard }, testInfo) => {
  const shop = join(dashboard.root, 'shop');
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(shop, path)), { recursive: true });
    await writeFile(join(shop, path), text);
  };
  for (const path of ['.env', '.env.local', 'packages/api/.npmrc', '.git/config', ...TOOL_SETTINGS, 'packages/api/.cursor/mcp.json']) await write(path, SECRET);
  for (const path of SHOWN) await write(path, 'shown = true');
  await symlink('../.env', join(shop, 'src', 'settings.ts'));
  await write('conf/values', SECRET);
  await symlink('values', join(shop, 'conf', '.env'));
  await symlink('../.vscode/mcp.json', join(shop, 'src', 'servers.json'));
  await mkdir(join(shop, 'conf', '.cursor'));
  await symlink('../values', join(shop, 'conf', '.cursor', 'mcp.json'));
  const list = (await (await fetch(`${dashboard.url}/api/projects/list`)).json()) as { projectId: string }[];
  const base = `${dashboard.url}/api/projects/${list[0]!.projectId}`;
  const seen: Record<string, string> = {};
  const ask = async (filePath: string) => {
    const id = `approval_1700000000001_${filePath.replace(/\W/g, '')}`;
    await dashboard.write('shop', `approvals/files/${id}.json`, JSON.stringify({ id, title: filePath, filePath, type: 'document', status: 'pending', createdAt: new Date().toISOString(), category: 'spec', categoryName: 'files' }));
    const reply = await fetch(`${base}/approvals/${id}/content`);
    seen[filePath] = `${reply.status} ${await reply.text()}`;
    return id;
  };
  for (const path of SHOWN) {
    await ask(path);
    expect.soft(seen[path]).toContain('shown = true');
  }
  let id = '';
  for (const path of ['.env.local', 'packages/api/.npmrc', '.git/config', 'src/settings.ts', 'conf/.env', ...TOOL_SETTINGS, 'packages/api/.cursor/mcp.json', '.cursor/../.cursor//mcp.json', 'src/servers.json', 'conf/.cursor/mcp.json', '.env']) {
    id = await ask(path);
    expect.soft(seen[path]).toContain(REFUSED);
  }
  // Also a version from before
  const timestamp = new Date().toISOString();
  for (const [from, approvalId] of [['.env', id], ['.cursor/mcp.json', await ask('docs/mcp.json')]] as const) {
    const folder = `approvals/files/.snapshots/${basename(from)}`;
    const version = { version: 1, timestamp, trigger: 'initial', approvalId, approvalTitle: from };
    await dashboard.write('shop', `${folder}/metadata.json`, JSON.stringify({ filePath: from, currentVersion: 1, snapshots: [{ ...version, filename: 'snapshot-001.json' }] }));
    await dashboard.write('shop', `${folder}/snapshot-001.json`, JSON.stringify({ ...version, id: 's', status: 'pending', content: SECRET, fileStats: { size: 1, lines: 1, lastModified: timestamp } }));
    seen[`versions of ${from}`] = await (await fetch(`${base}/approvals/${approvalId}/snapshots`)).text();
  }
  await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen, null, 1));
  expect(JSON.stringify(seen)).not.toContain(SECRET);

  await page.goto(`/reviews/${id}`);
  await expect(page.getByText(REFUSED)).toBeVisible();
  await page.getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('textbox', { name: 'Reason' }).fill('Not a document');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect.poll(async () => JSON.parse(await dashboard.read('shop', `approvals/files/${id}.json`)).status).toBe('rejected');
});

test('a .spec-workflow folder that is a link to the settings of a tool does not open them either', async ({ dashboard }) => {
  const linked = join(dashboard.root, 'linked');
  await mkdir(join(linked, '.cursor'), { recursive: true });
  await writeFile(join(linked, '.cursor', 'mcp.json'), SECRET);
  await writeFile(join(linked, '.cursor', 'notes.md'), 'shown = true');
  await symlink('.cursor', join(linked, '.spec-workflow'), 'junction');
  const id = await dashboard.addProject('linked');
  const ask = async (filePath: string) => {
    await dashboard.write('linked', 'approvals/files/one.json', JSON.stringify({ id: 'one', title: 'One', filePath, type: 'document', status: 'pending', createdAt: new Date().toISOString(), category: 'spec', categoryName: 'files' }));
    return (await fetch(`${dashboard.url}/api/projects/${id}/approvals/one/content`)).text();
  };
  expect(await ask('notes.md')).toContain('shown = true');
  expect(await ask('mcp.json')).toContain(REFUSED);
});

test('an image of a spec opens only if the file behind it is an image', async ({ dashboard }) => {
  const shop = join(dashboard.root, 'shop');
  await writeFile(join(shop, '.env'), SECRET);
  await writeFile(join(shop, 'real.png'), 'image');
  await symlink('.env', join(shop, 'logo.png'));
  await symlink('real.png', join(shop, 'photo.png'));
  await symlink('../..', dashboard.path('shop', 'specs', 'img'), 'junction');
  const list = (await (await fetch(`${dashboard.url}/api/projects/list`)).json()) as { projectId: string }[];
  const get = async (name: string) => {
    const reply = await fetch(`${dashboard.url}/api/projects/${list[0]!.projectId}/specs/img/assets/${name}`);
    return [reply.status, await reply.text()];
  };
  expect(await get('photo.png')).toEqual([200, 'image']);
  expect(await get('logo.png')).toEqual([404, '{"error":"Asset not found"}']);
});

test('a worktree inside the .git folder of its repository has reviews like any other', async ({ dashboard }) => {
  const main = join(dashboard.root, 'main');
  const tree = join(main, '.git', 'trees', 'inner');
  await mkdir(main);
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', ...args], { cwd: main });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'Start');
  git('worktree', 'add', '-q', tree);
  await writeFile(join(tree, 'b.ts'), 'shown = true');
  const id = await dashboard.addProject(join('main', '.git', 'trees', 'inner'));
  const contentOf = async (filePath: string) => {
    await dashboard.write('main', 'approvals/files/one.json', JSON.stringify({ id: 'one', title: 'One', filePath, type: 'document', status: 'pending', createdAt: new Date().toISOString(), category: 'spec', categoryName: 'files' }));
    return (await fetch(`${dashboard.url}/api/projects/${id}/approvals/one/content`)).status;
  };
  expect(await contentOf('b.ts')).toBe(200);
  expect(await contentOf('.git/config')).toBe(415);
});

test('a spec or steering document opens only if the file behind it is Markdown', async ({ dashboard }) => {
  const env = join(dashboard.root, 'shop', 'settings.env');
  await writeFile(env, SECRET);
  await dashboard.write('shop', '../docs/tech.md', '# From docs');
  for (const [path, target] of [['specs/linked/design.md', env], ['specs/linked/tasks.md', env], ['steering/structure.md', env], ['specs/linked/requirements.md', join(dashboard.root, 'shop', 'docs', 'tech.md')]]) {
    await mkdir(dirname(dashboard.path('shop', path!)), { recursive: true });
    await rm(dashboard.path('shop', path!), { force: true });
    await symlink(target!, dashboard.path('shop', path!));
  }
  const list = (await (await fetch(`${dashboard.url}/api/projects/list`)).json()) as { projectId: string }[];
  const base = `${dashboard.url}/api/projects/${list[0]!.projectId}`;
  const all = (await (await fetch(`${base}/specs/linked/all`)).json()) as Record<string, { content: string } | null>;
  expect(all).toMatchObject({ requirements: { content: '# From docs' }, design: null, tasks: null });
  expect(((await (await fetch(`${base}/steering/structure`)).json()) as { content: string }).content).toBe('');
  const saved = await fetch(`${base}/specs/linked/design`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: '# New' }) });
  expect(await saved.json()).toEqual({ error: 'This document is a link to a file that does not end in .md, so it is not opened.' });
  expect(await readFile(env, 'utf8')).toBe(SECRET);
});

test('an agent over stdio gets the reason when it asks for a review of such a file', async ({ dashboard }) => {
  const shop = join(dashboard.root, 'shop');
  for (const path of ['.env', ...TOOL_SETTINGS]) {
    await mkdir(dirname(join(shop, path)), { recursive: true });
    await writeFile(join(shop, path), SECRET);
  }
  await mkdir(join(shop, 'src'), { recursive: true });
  await writeFile(join(shop, 'src', 'a.ts'), 'export {};');
  const agent = new Client({ name: 'e2e', version: '1.0.0' });
  await agent.connect(new StdioClientTransport({ command: process.execPath, args: [join(DIST, 'index.js'), shop], env: { ...process.env, SPEC_WORKFLOW_HOME: dashboard.home } as Record<string, string>, stderr: 'ignore' }));
  try {
    const ask = async (filePath: string) => JSON.stringify(await agent.callTool({ name: 'approvals', arguments: { action: 'request', title: filePath, filePath, type: 'document', category: 'spec', categoryName: 'files' } }));
    for (const path of ['.env', ...TOOL_SETTINGS]) expect.soft(await ask(path)).toContain(REFUSED);
    expect(await ask('src/a.ts')).toContain('Approval request created successfully');
  } finally {
    await agent.close();
  }
});
