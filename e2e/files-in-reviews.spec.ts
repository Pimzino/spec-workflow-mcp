import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { expect, test } from './helpers/test';

const SECRET = 'TOKEN=not-for-reviews';
test.use({ allowErrors: [/404|415/] });

test('a review shows source code, but no file whose name starts with a dot and nothing in .git', async ({ page, dashboard }, testInfo) => {
  const shop = join(dashboard.root, 'shop');
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(shop, path)), { recursive: true });
    await writeFile(join(shop, path), text);
  };
  for (const path of ['.env', '.env.local', 'packages/api/.npmrc', '.git/config']) await write(path, SECRET);
  for (const path of ['src/a.ts', '.github/workflows/ci.yml', '.vscode/settings.json']) await write(path, 'shown = true');
  await symlink('../.env', join(shop, 'src', 'settings.ts'));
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
  for (const path of ['src/a.ts', '.github/workflows/ci.yml', '.vscode/settings.json']) {
    await ask(path);
    expect.soft(seen[path]).toContain('shown = true');
  }
  let id = '';
  for (const path of ['.env.local', 'packages/api/.npmrc', '.git/config', 'src/settings.ts', '.env']) {
    id = await ask(path);
    expect.soft(seen[path]).toContain('its name starts with a dot or it is in a .git folder');
  }
  await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen, null, 1));
  expect(JSON.stringify(seen)).not.toContain(SECRET);

  await page.goto(`/reviews/${id}`);
  await expect(page.getByText('This file cannot be reviewed, because its name starts with a dot')).toBeVisible();
  await page.getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('textbox', { name: 'Reason' }).fill('Not a document');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect.poll(async () => JSON.parse(await dashboard.read('shop', `approvals/files/${id}.json`)).status).toBe('rejected');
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
  await writeFile(join(shop, '.env'), SECRET);
  await mkdir(join(shop, 'src'), { recursive: true });
  await writeFile(join(shop, 'src', 'a.ts'), 'export {};');
  const agent = new Client({ name: 'e2e', version: '1.0.0' });
  await agent.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, '..', 'dist', 'index.js'), shop], env: { ...process.env, SPEC_WORKFLOW_HOME: dashboard.home } as Record<string, string>, stderr: 'ignore' }));
  try {
    const ask = async (filePath: string) => JSON.stringify(await agent.callTool({ name: 'approvals', arguments: { action: 'request', title: filePath, filePath, type: 'document', category: 'spec', categoryName: 'files' } }));
    expect(await ask('.env')).toContain('its name starts with a dot or it is in a .git folder');
    expect(await ask('src/a.ts')).toContain('Approval request created successfully');
  } finally {
    await agent.close();
  }
});
