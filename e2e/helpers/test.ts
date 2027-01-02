import { test as base, expect, type Page } from '@playwright/test';
import { Dashboard } from './dashboard';
import { seedShop } from './seed';

/** How Firefox and WebKit write about a server that says no or is gone. In Chromium, each test names what it expects. */
const NETWORK = /^console: .*(?:WebSocket|ws:\/\/|Failed to load resource|Importing a module script failed)/;
/** Firefox has a setting for it in playwright.config.ts. WebKit never lets a test read the clipboard. */
export const readClipboard = async ({ browserName }: { browserName: string }, use: (permissions: string[]) => Promise<void>) => use(browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : []);

interface Fixtures {
  dashboard: Dashboard;
  /** Console errors a test expects, such as the one for a server it stopped. */
  allowErrors: RegExp[];
  watch: void;
}

export const test = base.extend<Fixtures>({
  allowErrors: [[], { option: true }],
  dashboard: async ({}, use) => {
    const dashboard = await Dashboard.create();
    await seedShop(dashboard);
    await dashboard.start();
    await dashboard.addProject('shop');
    await use(dashboard);
    await dashboard.dispose();
  },
  baseURL: async ({ dashboard }, use) => use(dashboard.url),
  // Every test also proves that the page logs no error and loads nothing from another site
  watch: [
    async ({ page, dashboard, allowErrors, browserName }, use) => {
      const allowed = browserName === 'chromium' ? allowErrors : [...allowErrors, NETWORK];
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
      page.on('console', (message) => message.type() === 'error' && problems.push(`console: ${message.text()}`));
      page.on('request', (request) => {
        if (!request.url().startsWith(dashboard.url) && !/^(?:data|blob):/.test(request.url())) problems.push(`external request: ${request.url()}`);
      });
      await use();
      expect(problems.filter((problem) => !allowed.some((pattern) => pattern.test(problem)))).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

const isMac = process.platform === 'darwin';
/** macOS has no Control+End, and Shift+Home selects everything up to the top there. */
export const TO_END = isMac ? 'Meta+ArrowDown' : 'Control+End';
export const SELECT_TO_LINE_START = isMac ? 'Shift+Meta+ArrowLeft' : 'Shift+Home';

/** Selects text in the rendered document the way a mouse does, and opens the comment field. */
export async function commentOn(page: Page, text: string, comment: string): Promise<void> {
  await page.locator('.doc').evaluate((doc, wanted) => {
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const at = node.data.indexOf(wanted);
      if (at < 0) continue;
      node.parentElement?.scrollIntoView({ block: 'center' });
      getSelection()?.setBaseAndExtent(node, at, node, at + wanted.length);
      return;
    }
    throw new Error(`"${wanted}" is not in the document`);
  }, text);
  await page.getByRole('button', { name: /^Comment( ?c)?$/ }).click();
  await page.getByRole('textbox', { name: 'Your comment' }).fill(comment);
  await page.getByRole('button', { name: 'Add comment' }).click();
}
