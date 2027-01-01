import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { expect, test } from './helpers/test';

const TASKS = '# Tasks\n\n- [-] 1. Build the form\n- [ ] 2. Send the email\n';

/** Opens a project in which only some folders exist. Git, for example, does not keep empty ones. */
async function openFresh(page: Page, dashboard: Dashboard, path: string) {
  await mkdir(join(dashboard.root, 'fresh'), { recursive: true });
  const id = await dashboard.addProject('fresh');
  await page.goto(path);
  await page.getByTestId('project-dropdown-toggle').click();
  await page.getByTestId(`project-dropdown-item-${id}`).click();
}

test('a new folder is no news about tasks that did not change', async ({ page, dashboard }, testInfo) => {
  await dashboard.write('fresh', 'specs/demo/tasks.md', TASKS);
  await openFresh(page, dashboard, '/tasks');
  await expect(page.getByText('Build the form').first()).toBeVisible();
  // The update after the start of the project
  await page.waitForTimeout(3000);
  await dashboard.requestApproval('fresh', { spec: 'demo', doc: 'design', title: 'Design of the demo', hoursAgo: 0 });
  await expect(page.getByText('Design of the demo').first()).toBeVisible();
  // The dashboard looks for new folders every 2 seconds
  const started = await page.getByText(/started/i).first().waitFor({ timeout: 3000 }).then(() => true, () => false);
  await page.screenshot({ path: testInfo.outputPath('news.png') });
  expect(started).toBe(false);
  await dashboard.write('fresh', 'specs/demo/tasks.md', TASKS.replace('[-]', '[x]').replace('[ ]', '[-]'));
  await expect(page.getByText(/started.*Send the email/i).first()).toBeVisible();
});

test('tasks that arrive together with their folder show on an open page', async ({ page, dashboard }) => {
  await openFresh(page, dashboard, '/tasks');
  await dashboard.write('fresh', 'aside/demo/tasks.md', TASKS);
  await page.waitForTimeout(3000);
  await rename(dashboard.path('fresh', 'aside'), dashboard.path('fresh', 'specs'));
  await expect(page.getByText('Build the form').first()).toBeVisible();
});
