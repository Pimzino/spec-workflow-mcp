import { request as httpRequest } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { Dashboard } from './dashboard';
import { seedShop } from './seed';
import { expect, test as base } from './test';

export const PASSWORD = 'correct horse battery staple';
export const REFUSED = 78;

export interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Sends exactly these headers. fetch would replace some, such as Host. */
export function call(url: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> {
  const { port } = new URL(url);
  return new Promise((resolve, reject) => {
    const sent = httpRequest({ agent: false, host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, ...(body !== undefined && { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(JSON.stringify(body))) }), ...headers } }, (reply) => {
      let text = '';
      reply.setEncoding('utf8').on('data', (chunk) => (text += chunk)).on('end', () => resolve({ status: reply.statusCode!, headers: reply.headers, body: text }));
    });
    sent.on('upgrade', (reply, socket) => {
      socket.destroy();
      resolve({ status: reply.statusCode!, headers: reply.headers, body: '' });
    });
    sent.on('error', reject).end(body === undefined ? undefined : JSON.stringify(body));
  });
}

export const codeIn = (text: string) => {
  const code = /\/setup#([\w-]{43})$/m.exec(text)?.[1];
  if (!code) throw new Error(`No link in:\n${text}`);
  return code;
};
export const cookieOf = ({ headers }: Reply) => (headers['set-cookie'] as string[]).filter((cookie) => !/Max-Age=0/.test(cookie)).map((cookie) => cookie.split(';')[0]).join('; ');

/** Uses the link that the start printed. */
export async function setPassword(dashboard: Dashboard, text = dashboard.log, password = PASSWORD): Promise<string> {
  const reply = await call(dashboard.url, 'POST', '/api/auth/link', { origin: dashboard.url }, { code: codeIn(text), password });
  expect(reply.status, reply.body).toBe(200);
  return cookieOf(reply);
}

export const signIn = (dashboard: Dashboard, password: string, headers: Record<string, string> = {}, username?: string) =>
  call(dashboard.url, 'POST', '/api/auth/sign-in', { origin: dashboard.url, ...headers }, { method: 'local', password, username });

export const connect = async (url: string, token?: string) => {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} } }));
  return client;
};

export const test = base.extend<{ args: string[]; env: Record<string, string>; seed: boolean }>({
  args: [['--auth', 'password'], { option: true }],
  env: [{}, { option: true }],
  seed: [true, { option: true }],
  dashboard: async ({ args, env, seed }, use, testInfo) => {
    const dashboard = await Dashboard.create(env, args);
    if (seed) await seedShop(dashboard);
    await dashboard.start();
    await use(dashboard);
    await dashboard.stop();
    await mkdir(testInfo.outputDir, { recursive: true });
    await writeFile(testInfo.outputPath('audit.log'), await readFile(join(dashboard.home, 'audit.log'), 'utf8').catch(() => ''));
    await dashboard.dispose();
  },
  // The browser reports every refused request
  allowErrors: [/401|403|404|409|410|429|no valid credentials available|establish a connection to the server at ws:|bad response from the server/],
});

/** Reads or changes what only the program should, to check it or to skip time. */
export function inDatabase<T>(dashboard: Dashboard, task: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(join(dashboard.home, 'auth.db'), { timeout: 5000 });
  try {
    return task(db);
  } finally {
    db.close();
  }
}

/** What to take away to get the database of each earlier version, the newest step first. */
const UNDO: [version: number, sql: string][] = [
  [3, 'DROP TABLE directory_person; ALTER TABLE try DROP COLUMN forgetAt'],
  [2, 'DROP TABLE sign_in_method; DROP TABLE person_groups'],
  [1, "DROP TABLE review; DELETE FROM state WHERE key = 'people'; UPDATE user SET name = 'admin'; ALTER TABLE user DROP COLUMN lastSignInAt"],
];
export const makeOlder = (dashboard: Dashboard, version: number) =>
  inDatabase(dashboard, (db) => db.exec(`${UNDO.filter(([older]) => older >= version).map(([, sql]) => sql).join('; ')}; PRAGMA user_version = ${version}`));

/** One person with a browser of their own. */
export interface Member {
  context: BrowserContext;
  page: Page;
  password: string;
  /** For requests without the browser. */
  headers: () => Promise<Record<string, string>>;
}

export const ADMIN = { name: 'Priya Shah', username: 'priya' };

/** The public address of a dashboard, and the proxy that leads there. */
export type Outside = { url: string; proxy: string };

export async function openBrowser(browser: Browser, dashboard: Dashboard, password: string, outside?: Outside): Promise<Member> {
  const url = outside?.url ?? dashboard.url;
  const context = await browser.newContext({ baseURL: url, ...(outside && { proxy: { server: outside.proxy }, ignoreHTTPSErrors: true }), viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  return {
    context,
    page: await context.newPage(),
    password,
    headers: async () => ({ origin: url, cookie: (await context.cookies(url)).map(({ name, value }) => `${name}=${value}`).join('; ') }),
  };
}

/** Opens the link from the start and creates the first account, as the first admin does. */
export async function createFirstAdmin(browser: Browser, dashboard: Dashboard, text = dashboard.log, outside?: Outside): Promise<Member> {
  const admin = await openBrowser(browser, dashboard, PASSWORD, outside);
  const { page } = admin;
  await page.goto(`/setup#${codeIn(text)}`);
  await expect(page.getByRole('heading', { name: 'Create the first account' })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill(ADMIN.name);
  await page.getByLabel('Username').fill(ADMIN.username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Connect your agents' })).toHaveCount(0);
  return admin;
}

/** Adds a person on the page and returns the link. The dashboard needs a project by now. */
export async function invite({ page }: Member, name: string, username: string, role: 'Admin' | 'Reviewer' | 'Viewer'): Promise<string> {
  await page.goto('/settings/people');
  await page.getByRole('button', { name: 'Add person' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Username').fill(username);
  await dialog.getByLabel('Role').selectOption(role);
  await dialog.getByLabel('Your dashboard password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`(Send this link to|The link for) ${name}`) })).toBeFocused();
  return page.getByText('/setup#').innerText();
}

/** Opens an invitation in a new browser and chooses a password. */
export async function accept(browser: Browser, dashboard: Dashboard, link: string, password: string): Promise<Member> {
  const member = await openBrowser(browser, dashboard, password);
  await member.page.goto(link);
  await member.page.getByLabel('Password', { exact: true }).fill(password);
  await member.page.getByRole('button', { name: 'Set password' }).click();
  await expect(member.page.getByRole('heading', { name: 'Set your password' })).toHaveCount(0);
  return member;
}

/** A page on a desktop and a phone, light and dark. */
export const shoot = async (page: Page, path: (name: string) => string, name: string) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [size, viewport] of Object.entries({ desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } })) {
      // The page scrolls inside its frame, so the window grows with it
      await page.setViewportSize(viewport);
      const hidden = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('main, html')].map((part) => part.scrollHeight - part.clientHeight)));
      await page.setViewportSize({ ...viewport, height: viewport.height + hidden });
      await page.waitForTimeout(250);
      await page.screenshot({ path: path(`${name}-${size}-${colorScheme}.png`) });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
};
