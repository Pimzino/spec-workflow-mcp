import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './helpers/test';

test('creates a weekly job, runs it, turns it off and deletes it', async ({ page }) => {
  await page.goto('/automation');
  await page.getByRole('button', { name: 'New job' }).click();
  const form = page.getByRole('dialog', { name: 'New job' });
  await form.getByRole('combobox', { name: 'Action' }).selectOption('cleanup-specs');
  await expect(form).toContainText('Nothing is deleted');
  await form.getByRole('combobox', { name: 'Template' }).selectOption({ label: 'Sundays at 02:00 · older than 60 days' });
  await form.getByRole('textbox', { name: 'Name' }).fill('Tidy up');
  await form.getByRole('spinbutton', { name: 'Days since the last change' }).fill('0');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Enter a whole number above 0.')).toBeVisible();
  await form.getByRole('spinbutton', { name: 'Days since the last change' }).fill('90');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();

  await page.getByRole('link', { name: 'Tidy up' }).click();
  const panel = page.getByRole('complementary', { name: 'Tidy up' });
  await expect(panel).toContainText('0 2 * * 0');
  await expect(panel).toContainText('No runs yet');

  await page.getByRole('button', { name: 'Actions for Tidy up' }).click();
  await page.getByRole('menuitem', { name: 'Run now' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByText('Finished: Tidy up')).toBeVisible();
  await expect(panel).toContainText('Succeeded');

  const enabled = page.getByRole('switch', { name: 'Enabled: Tidy up' });
  await enabled.click();
  await expect(enabled).not.toBeChecked();
  await page.reload();
  await expect(enabled).not.toBeChecked();

  await page.getByRole('button', { name: 'Actions for Tidy up' }).click();
  await page.getByRole('menuitem', { name: 'Delete job' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete job' }).click();
  await expect(page.getByRole('heading', { name: 'No jobs' })).toBeVisible();
});

test('counts archived and deleted specs separately, also in old entries', async ({ page }) => {
  const job = { id: 'j', name: 'Tidy up', type: 'cleanup-specs', enabled: true, config: { daysOld: 90 }, schedule: '0 2 * * 0', createdAt: '2026-01-01T00:00:00Z' };
  const run = { executedAt: '2026-01-03T00:00:00Z', success: true, duration: 100, itemsProcessed: 5 };
  await page.route('**/api/jobs', (route) => route.fulfill({ json: [job] }));
  await page.route('**/api/jobs/j/history*', (route) => route.fulfill({ json: [{ ...run, itemsArchived: 3, itemsDeleted: 0 }, { ...run, executedAt: '2025-12-01T00:00:00Z', itemsDeleted: 2 }] }));
  await page.route('**/api/jobs/j/stats', (route) => route.fulfill({ json: { totalExecutions: 2, successRate: 100, totalItemsDeleted: 2 } }));
  await page.goto('/automation?job=j');
  const panel = page.getByRole('complementary', { name: 'Tidy up' });
  await expect(panel).toContainText('Archived: 3, deleted: 0');
  await expect(panel).toContainText('Archived: 0, deleted: 2');
});

test('a run that failed for some specs shows what it did and what went wrong', async ({ page }) => {
  const job = { id: 'j', name: 'Tidy up', type: 'cleanup-specs', enabled: true, config: { daysOld: 90 }, schedule: '0 2 * * 0', createdAt: '2026-01-01T00:00:00Z' };
  const error = 'Specs that could not be cleaned up: 1.';
  const run = { startTime: '2026-01-03T00:00:00Z', executedAt: '2026-01-03T00:00:00Z', success: false, duration: 100, itemsProcessed: 5, itemsArchived: 2, itemsDeleted: 0, error };
  await page.route('**/api/jobs', (route) => route.fulfill({ json: [job] }));
  await page.route('**/api/jobs/j/run', (route) => route.fulfill({ json: run }));
  await page.route('**/api/jobs/j/history*', (route) => route.fulfill({ json: [run, { ...run, executedAt: '2026-01-02T00:00:00Z', itemsArchived: 0 }] }));
  await page.route('**/api/jobs/j/stats', (route) => route.fulfill({ json: { totalExecutions: 2, successRate: 0, totalItemsDeleted: 0, totalItemsArchived: 2 } }));
  await page.goto('/automation?job=j');
  const entries = page.getByRole('complementary', { name: 'Tidy up' }).getByRole('listitem');
  await expect(entries.first()).toContainText('Partly failed');
  await expect(entries.first()).toContainText('Archived: 2, deleted: 0');
  await expect(entries.first()).toContainText(error);
  await expect(entries.nth(1)).toContainText(/^Failed/);
  await page.getByRole('button', { name: 'Actions for Tidy up' }).click();
  await page.getByRole('menuitem', { name: 'Run now' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByText('Partly failed: Tidy up')).toBeVisible();
  await expect(page.getByText(`Archived: 2, deleted: 0. ${error}`)).toBeVisible();
});

test('a saved job with a schedule that is no longer accepted says so until it is edited', async ({ page, dashboard }) => {
  const job = { id: 'j', name: 'Tidy up', type: 'cleanup-specs', enabled: true, config: { daysOld: 90 }, schedule: '15W 2 * * 0', createdAt: '2026-01-01T00:00:00Z' };
  await writeFile(join(dashboard.home, 'settings.json'), JSON.stringify({ automationJobs: [job] }));
  await page.goto('/automation');
  await expect(page.getByRole('row', { name: /Tidy up/ })).toContainText('Cannot run');
  await page.getByRole('link', { name: 'Tidy up' }).click();
  const panel = page.getByRole('complementary', { name: 'Tidy up' });
  await expect(panel).toContainText('Invalid cron schedule');
  await expect(panel).toContainText('The job does not run until you edit it.');

  await page.getByRole('button', { name: 'Actions for Tidy up' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const form = page.getByRole('dialog', { name: 'Edit job' });
  await form.getByRole('combobox', { name: 'Schedule' }).selectOption('weekly');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('row', { name: /Tidy up/ })).not.toContainText('Cannot run');
  await expect(panel).not.toContainText('Invalid cron schedule');
});

test.describe(() => {
  test.use({ allowErrors: [/400/] });
  test('shows what the server says about a bad schedule', async ({ page }) => {
    await page.goto('/automation');
    await page.getByRole('button', { name: 'New job' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('combobox', { name: 'Schedule' }).selectOption('custom');
    await form.getByRole('textbox', { name: 'Cron expression' }).fill('0 0 2 ? * SUN');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByRole('alert')).toContainText('Invalid cron schedule');
  });
});
