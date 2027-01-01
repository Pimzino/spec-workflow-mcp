import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './helpers/test';

const languages = readdirSync(join(import.meta.dirname, '../src/dashboard_frontend/src/locales')).map((file) => file.replace('.json', ''));
const pages = ['/', '/reviews', '/specs', '/specs/checkout-redesign/tasks', '/tasks', '/logs', '/activity', '/steering', '/automation', '/connect', '/connect/claude-desktop', '/settings/about', '/projects'];

for (const language of languages) {
  test(`every page fits and is translated: ${language}`, async ({ page }) => {
    test.slow();
    await page.addInitScript((code) => localStorage.setItem('preferred-language', code), language);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of pages) {
        await page.goto(path);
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
        expect.soft(state.sideways, `${path} at ${width}px scrolls sideways`).toBeLessThanOrEqual(0);
        expect.soft(state.tables, `${path} at ${width}px cuts a table`).toBe(0);
        // A missing text shows its key, such as `nav.reviews`
        expect.soft(state.text, `${path} shows a text key`).not.toMatch(/\b(?:nav|connect|ui|status|phase|overview|reviews?|specs?|tasks|logs|table|automation|prefs|about|steering|projects|activity|editor|version)\.[a-z][A-Za-z.]+\b(?<!\.md)(?<!\.ts)/);
      }
    }
  });
}
