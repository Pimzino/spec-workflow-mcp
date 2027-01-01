import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { expect, test } from './helpers/test';

const languages = readdirSync(join(import.meta.dirname, '../src/dashboard_frontend/src/locales')).map((file) => file.replace('.json', ''));
const pages = ['/', '/reviews', '/specs', '/specs/checkout-redesign/tasks', '/tasks', '/logs', '/activity', '/steering', '/automation', '/connect', '/connect/claude-desktop', '/settings/login', '/settings/about', '/projects'];

async function checkPage(page: Page, name: string, width: number, language: string) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  // Late text and fonts change the widths
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
  const state = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const tables = [...document.querySelectorAll('table')].filter((table) => table.offsetWidth > table.parentElement!.clientWidth + 1).length;
    return { sideways: Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth), tables, text: document.body.innerText };
  });
  expect.soft(state.sideways, `${name} at ${width}px scrolls sideways`).toBeLessThanOrEqual(0);
  expect.soft(state.tables, `${name} at ${width}px cuts a table`).toBe(0);
  // A missing text shows its key, such as `nav.reviews`
  expect.soft(state.text, `${name} shows a text key`).not.toMatch(/\b(?:nav|connect|ui|status|phase|overview|reviews?|specs?|tasks|logs|table|automation|prefs|about|steering|projects|activity|editor|version|login|loginSettings|tokens|people)\.[a-z][A-Za-z.]+\b(?<!\.md)(?<!\.ts)/);
}

for (const language of languages) {
  test(`every page fits and is translated: ${language}`, async ({ page }) => {
    test.slow();
    await page.addInitScript((code) => localStorage.setItem('preferred-language', code), language);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of pages) {
        await page.goto(path);
        await checkPage(page, path, width, language);
      }
    }
  });
}

/** Every language, on a desktop and a phone. */
async function checkEverywhere(page: Page, name: string, path: string, outputPath: (file: string) => string) {
  for (const language of languages) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/favicon.svg');
      await page.evaluate((chosen) => localStorage.setItem('preferred-language', chosen), language);
      await page.goto(path);
      await checkPage(page, name, width, language);
      await page.screenshot({ path: outputPath(`${name}-${language}-${width}.png`) });
    }
  }
}

/** Without a type, because there is no content. */
async function signOut(page: Page, dashboard: Dashboard) {
  expect((await page.request.post('/api/auth/sign-out', { headers: { origin: dashboard.url } })).status()).toBe(200);
  await page.goto('/');
  await expect(page.locator('input[type=password]')).toBeVisible();
}

test.describe('the login', () => {
  test.use({ allowErrors: [/401|410/] });
  test('its pages fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    test.setTimeout(240_000);
    await dashboard.stop();
    await dashboard.start(['--auth', 'password']);
    const code = /\/setup#(\S+)/.exec(dashboard.log)![1]!;
    const each = (name: string, path: string) => checkEverywhere(page, name, path, (file) => testInfo.outputPath(file));
    await each('get-the-link', '/');
    await each('set-password', `/setup#${code}`);
    const origin = { origin: dashboard.url, 'content-type': 'application/json' };
    const reply = await page.request.post('/api/auth/link', { headers: origin, data: { code, password: 'correct horse battery' } });
    expect(reply.status()).toBe(200);
    await page.request.post('/api/auth/tokens', { headers: origin, data: { name: 'Claude Code on a laptop with a very long name' } });
    await each('tokens', '/settings/tokens');
    await each('login-on', '/settings/login');
    await each('connect', '/connect/cursor');
    await signOut(page, dashboard);
    await each('sign-in', '/');
  });

  /** A dashboard with accounts. `each` opens a page in every language. */
  const openTeam = async (page: Page, dashboard: Dashboard, outputPath: (file: string) => string) => {
    test.setTimeout(240_000);
    await dashboard.stop();
    await dashboard.start(['--auth', 'accounts']);
    const headers = { origin: dashboard.url, 'content-type': 'application/json' };
    const password = 'correct horse battery';
    const post = async (path: string, data: object) => {
      const reply = await page.request.post(`/api/${path}`, { headers, data });
      expect(reply.status(), await reply.text()).toBe(200);
      return (await reply.json()) as { url: string };
    };
    return {
      each: (name: string, path: string) => checkEverywhere(page, name, path, outputPath),
      post,
      password,
      link: `/setup#${/\/setup#(\S+)/.exec(dashboard.log)![1]!}`,
      createAdmin: () => post('auth/link', { code: /\/setup#(\S+)/.exec(dashboard.log)![1]!, name: 'Maximiliane von Hohenfels-Oberndorf', username: 'maximiliane.hohenfels', password }),
      invite: async (name: string, username: string, role: string) => new URL((await post('auth/people', { name, username, role })).url),
    };
  };

  test('the pages in front of accounts fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    const { each, post, password, link, createAdmin, invite } = await openTeam(page, dashboard, (file) => testInfo.outputPath(file));
    await each('team-get-the-link', '/');
    await each('team-first-account', link);
    await createAdmin();
    const invitation = await invite('Lena Novak', 'lena', 'viewer');
    await signOut(page, dashboard);
    await each('team-sign-in', '/');
    await each('team-invitation', invitation.pathname + invitation.hash);
    await each('team-link-gone', '/setup#none');
    await post('auth/link', { code: invitation.hash.slice(1), password });
    await each('team-viewer-connect', '/connect/cursor');
  });

  test('the pages of a team fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    const { each, post, createAdmin, invite } = await openTeam(page, dashboard, (file) => testInfo.outputPath(file));
    await createAdmin();
    await invite('Tom Berg', 'tom', 'reviewer');
    await post('auth/tokens', { name: 'Claude Code on a laptop with a very long name' });
    const [project] = (await (await page.request.get('/api/projects/list')).json()) as { projectId: string }[];
    const review = await dashboard.approval('shop', 'order-tracking');
    await post(`projects/${project!.projectId}/approvals/${review.id}/approve`, {});
    await dashboard.write('shop', 'approvals/order-tracking/by_hand.json', JSON.stringify({ ...review, id: 'by_hand', status: 'approved', respondedAt: new Date().toISOString() }));
    await each('team-people', '/settings/people');
    await each('team-login-on', '/settings/login');
    await each('team-tokens', '/settings/tokens');
    await each('team-history', '/specs/order-tracking/history');
  });
});
