import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, chromium, expect, test } from '@playwright/test';
import { LANGUAGES, textsFor } from '../src/host/i18n';
import { Project } from '../src/host/project';
import { Workspace } from './seed';

const built = (file: string) => readFileSync(join(__dirname, '../dist/webview', file), 'utf8');

const launch = () => chromium.launch({ executablePath: process.env.CHROME_PATH, channel: process.env.CHROME_PATH ? undefined : 'chrome' });

/** The page on its own, without VS Code: that is fast enough for every language and width. */
async function open(browser: Browser, language: string) {
  const page = await browser.newPage();
  await page.setContent('<style>:root { --vscode-font-size: 13px; --vscode-font-family: sans-serif; --vscode-editor-font-family: monospace }</style><div id="root"></div>');
  await page.addStyleTag({ content: built('main.css') });
  await page.evaluate(() => Object.assign(window, { acquireVsCodeApi: () => ({ postMessage() {}, getState() {}, setState() {} }) }));
  await page.addScriptTag({ content: built('main.js') });
  const receive = (...messages: unknown[]) => page.evaluate((all) => all.forEach((message) => postMessage(message, '*')), messages);
  await receive(textsFor(language));
  return { page, receive };
}

test('every view fits, in every language, down to the narrowest side bar', async () => {
  test.setTimeout(240_000);
  const folder = await mkdtemp(join(tmpdir(), 'swm-fit-'));
  const workspace = new Workspace(folder);
  await workspace.seed();
  await workspace.review('approval_5_long', 'checkout-redesign', 'specs/checkout-redesign/design.md', 'Quote-to-order conversion for international sales teams: requirements', 5, { comments: [{ id: 'c', type: 'general', comment: 'x', timestamp: '' }] });
  await workspace.discoveries('specs/checkout-redesign/Implementation Logs/task-2_20260102_abd.md', 'abd-2', 'Built the payment form and connected it with the international payment providers');
  const state = await new Project(folder).getState({ name: 'checkout-redesign', archived: false });
  const browser = await launch();
  const problems: string[] = [];
  for (const language of LANGUAGES) {
    const { page, receive } = await open(browser, language);
    await receive({ type: 'state', state });
    for (const width of [155, 170, 220, 300]) {
      await page.setViewportSize({ width, height: 900 });
      for (let tab = 0; tab < 6; tab++) {
        await page.getByRole('tab').nth(tab).click();
        for (const row of await page.locator('.row[aria-expanded=false]:enabled').all()) await row.click({ timeout: 500 }).catch(() => undefined);
        if (tab === 1) await page.locator('.toolbar .secondary').last().click();
        const wide = await page.evaluate(() => {
          const { clientWidth, scrollWidth } = document.documentElement;
          if (scrollWidth <= clientWidth) return null;
          const out = (e: Element) => e.getBoundingClientRect().right > clientWidth + 0.5 || e.getBoundingClientRect().left < -0.5;
          return [...document.querySelectorAll('#root *')].filter((e) => out(e) && ![...e.children].some(out)).map((e) => `${e.tagName}.${e.className} "${e.textContent?.slice(0, 20)}"`)[0] ?? 'unknown';
        });
        if (wide) problems.push(`${language}, ${width}px, view ${tab + 1}: ${wide}`);
        // The explanation of a choice stays on the page and leaves the choices free
        for (const button of await page.locator('.explained > button').all()) {
          await page.keyboard.press('Tab');
          await button.focus();
          await page.locator('.tooltip:popover-open[data-placed]').waitFor({ timeout: 2_000 });
          const bad = await button.evaluate((element) => {
            const tip = element.nextElementSibling!.getBoundingClientRect();
            const group = element.closest('[role=group]')!.getBoundingClientRect();
            return !element.nextElementSibling!.matches(':popover-open') || tip.left < 0 || tip.right > innerWidth || tip.bottom > innerHeight || tip.top < group.bottom;
          });
          if (bad) problems.push(`${language}, ${width}px: explanation of "${await button.textContent()}"`);
        }
      }
    }
    await page.close();
  }
  await browser.close();
  await rm(folder, { recursive: true, force: true });
  expect(problems).toEqual([]);
});

test('the keyboard goes on at Change, also when an older state arrives before the saved one', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'swm-focus-'));
  const workspace = new Workspace(folder);
  await workspace.seed();
  await workspace.discoveries('specs/checkout-redesign/Implementation Logs/task-2_20260102_abd.md', 'abd-2', 'Built the payment form');
  const project = new Project(folder);
  const read = async () => ({ type: 'state', state: await project.getState({ name: 'checkout-redesign', archived: false }) });
  const before = await read();
  const seen = before.state.selected!.logs.find(({ id }) => id === 'abd-2')!.discoveries![0]!;
  await project.decideDiscovery('checkout-redesign', 'abd-2', '1', 'plan-change', seen);
  const after = await read();
  const browser = await launch();
  const { page, receive } = await open(browser, 'en');
  await receive(before);
  await page.getByRole('tab', { name: /^Logs/ }).click();
  await page.getByRole('button', { name: /^Built the payment form/ }).click();
  const first = page.locator('.discovery').first();
  // Scrolling moves the choice away from its explanation
  await page.setViewportSize({ width: 300, height: 400 });
  await page.keyboard.press('Tab');
  await first.getByRole('button', { name: 'Plan should change' }).focus();
  await expect(page.locator('.tooltip:popover-open')).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.locator('.tooltip:popover-open')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.tooltip:popover-open')).toHaveCount(0);
  await first.getByRole('button', { name: 'Plan should change' }).press('Enter');
  await expect(first.getByRole('button', { name: 'Plan should change' })).toHaveAttribute('aria-disabled', 'true');
  await receive(before);
  await expect(first.getByRole('button', { name: 'Plan should change' })).toHaveAttribute('aria-disabled', 'false');
  await receive(after);
  await expect(first.getByRole('button', { name: 'Change choice' })).toBeFocused();
  await browser.close();
  await rm(folder, { recursive: true, force: true });
});
