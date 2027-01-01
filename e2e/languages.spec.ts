import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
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
  expect.soft(state.text, `${name} shows a text key`).not.toMatch(/\b(?:nav|connect|ui|status|phase|overview|reviews?|specs?|tasks|logs|table|automation|prefs|about|steering|projects|activity|editor|version|login|loginSettings|tokens)\.[a-z][A-Za-z.]+\b(?<!\.md)(?<!\.ts)/);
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

test.describe('the login', () => {
  test.use({ allowErrors: [/401/] });
  test('its pages fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    test.setTimeout(240_000);
    await dashboard.stop();
    await dashboard.start(['--auth', 'password']);
    const code = /\/setup#(\S+)/.exec(dashboard.log)![1]!;
    const each = async (name: string, path: string) => {
      for (const language of languages) {
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 800 });
          await page.goto('/favicon.svg');
          await page.evaluate((chosen) => localStorage.setItem('preferred-language', chosen), language);
          await page.goto(path);
          await checkPage(page, name, width, language);
          await page.screenshot({ path: testInfo.outputPath(`${name}-${language}-${width}.png`) });
        }
      }
    };
    await each('get-the-link', '/');
    await each('set-password', `/setup#${code}`);
    const origin = { origin: dashboard.url, 'content-type': 'application/json' };
    const reply = await page.request.post('/api/auth/link', { headers: origin, data: { code, password: 'correct horse battery' } });
    expect(reply.status()).toBe(200);
    await page.request.post('/api/auth/tokens', { headers: origin, data: { name: 'Claude Code on a laptop with a very long name' } });
    await each('tokens', '/settings/tokens');
    await each('login-on', '/settings/login');
    await each('connect', '/connect/cursor');
    await page.request.post('/api/auth/sign-out', { headers: origin });
    await each('sign-in', '/');
  });
});
