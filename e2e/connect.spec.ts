import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Dashboard } from './helpers/dashboard';
import { expect, readClipboard, test as base } from './helpers/test';

const test = base.extend({
  // No project: this is where somebody starts
  dashboard: async ({}, use) => {
    const dashboard = await Dashboard.create();
    await dashboard.start();
    await use(dashboard);
    await dashboard.dispose();
  },
  permissions: readClipboard,
});

test('the first page leads to a setup that works, for every tool in the guide', async ({ page, dashboard, browserName }, testInfo) => {
  test.skip(browserName === 'webkit', 'It reads the clipboard');
  await page.goto('/');
  await page.getByRole('link', { name: 'Show the setup for my AI tool' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Connect an AI tool' })).toBeVisible();

  const guide = await readFile(join(import.meta.dirname, '..', 'docs', 'CLIENTS.md'), 'utf8');
  const tools = [...guide.split(/^## /m)[1]!.matchAll(/^### (.+)$/gm)].map(([, name]) => name!);
  const links = page.getByRole('navigation', { name: 'AI tools' }).getByRole('link');
  await expect(links).toHaveText(tools);

  const address = `${dashboard.url}/mcp`;
  const copied: Record<string, string> = {};
  for (const name of tools) {
    await links.getByText(name, { exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: `${name} documentation` })).toHaveAttribute('href', /^https:/);
    await page.getByRole('button', { name: `Copy: Setup for ${name}` }).click();
    await expect(page.getByRole('button', { name: `Copied: Setup for ${name}` })).toBeVisible();
    copied[name] = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied[name], name).toBe(await page.locator('pre').first().innerText());
    if (name === 'Claude Desktop') {
      await expect(page.getByText('cannot reach this address')).toBeVisible();
      expect(JSON.parse(copied[name]!).mcpServers['spec-workflow'].command).toBe('npx');
    } else expect(copied[name], name).toContain(address);
    if (copied[name]!.startsWith('{')) JSON.parse(copied[name]!);
  }
  expect(copied['Claude Code']).toBe(`claude mcp add --scope user --transport http spec-workflow ${address}`);
  await testInfo.attach('copied.json', { body: JSON.stringify(copied, null, 2), contentType: 'application/json' });

  // An agent with the copied address makes the project appear, and the page stays
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(JSON.parse(copied.Cursor!).mcpServers['spec-workflow'].url)));
  await client.callTool({ name: 'spec-workflow-guide', arguments: { projectPath: dashboard.root } });
  await client.close();
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Connect' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 2, name: tools.at(-1)!, exact: true })).toBeVisible();
});

test('it says how to start at login, and works with the keyboard', async ({ page, dashboard }, testInfo) => {
  await page.goto('/connect/no-such-tool');
  await expect(page).toHaveURL(/\/connect$/);
  const { port } = new URL(dashboard.url);
  await expect(page.getByText(`npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on --port ${port}`)).toBeVisible();

  const codex = page.getByRole('link', { name: 'Codex', exact: true });
  await page.getByRole('link', { name: 'Claude Desktop', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(codex).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(codex).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('~/.codex/config.toml')).toBeVisible();
  await page.getByRole('button', { name: 'Copy: Setup for Codex' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toHaveCount(1);

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: testInfo.outputPath(`${colorScheme}.png`), fullPage: true });
  }
});
