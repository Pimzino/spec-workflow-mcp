import { chmod } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';

const document = 'specs/saved-addresses/requirements.md';

// React reports what a boundary caught
test.describe('content that cannot be rendered', () => {
  test.use({ allowErrors: [/./] });

  for (const [name, content, visible] of [
    ['a broken image address', '# Notes\n\nBefore ![x](assets/%E0.png) after', 'after'],
    ['very deep quotes', `# Notes\n\n${'>'.repeat(3000)} deep\n\nLast words`, 'Last words'],
    ['many NUL characters', `# Notes\n\n${'\0'.repeat(20_000)}\n\nLast words`, 'Last words'],
    ['very deep lists', `# Notes\n\n${Array.from({ length: 400 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')}\n\nLast words`, 'item 399'],
  ] as const) {
    test(`shows and reviews a document with ${name}`, async ({ page, dashboard }) => {
      test.setTimeout(30_000);
      await dashboard.write('shop', document, content);
      const id = await dashboard.requestApproval('shop', { spec: 'saved-addresses', doc: 'requirements', title: 'Unusual', hoursAgo: 100 });
      await page.goto(`/reviews/${id}`);
      await expect(page.getByLabel('Document', { exact: true }).getByText(visible, { exact: false }).last()).toBeAttached({ timeout: 5_000 });
      await page.getByRole('button', { name: 'Approve' }).click({ timeout: 5_000 });
      await expect.poll(async () => (await dashboard.approval('shop', 'saved-addresses')).status).toBe('approved');
      await page.goto('/specs/saved-addresses/requirements');
      await page.getByRole('button', { name: 'Edit' }).click();
      await expect(page.getByRole('textbox', { name: 'Markdown of Requirements' })).toBeVisible();
    });
  }

  test('an approval with a broken title does not take the project down', async ({ page, dashboard }) => {
    await dashboard.write('shop', 'approvals/gift-cards/approval_1_broken.json', JSON.stringify({ id: 'approval_1_broken', title: { a: 1 }, filePath: '.spec-workflow/specs/gift-cards/requirements.md', status: 'pending', createdAt: '2026-01-01T00:00:00Z', categoryName: { b: 2 } }));
    for (const path of ['/', '/reviews', '/specs', '/tasks', '/settings']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
    }
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('combobox', { name: 'Search' })).toBeVisible();
  });

  test('a page that fails leaves the navigation and the other pages usable', async ({ page }) => {
    await page.route('**/api/jobs', (route) => route.fulfill({ json: [{ id: 'j', name: { a: 1 }, type: 'cleanup-specs', enabled: true, config: { daysOld: 1 }, schedule: '* * * * *' }] }));
    await page.goto('/automation');
    await expect(page.getByText('Something went wrong')).toBeVisible();
    await expect(page.getByTestId('project-dropdown-toggle')).toBeVisible();
    await page.getByRole('link', { name: 'Specs', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Checkout redesign' })).toBeVisible();
  });
});

test('links in diagrams do not open', async ({ page, dashboard }) => {
  await dashboard.write('shop', document, '# Notes\n\n```mermaid\ngraph LR\n  A[Page] --> B[API]\n  click A "https://example.com/" "tip" _self\n  click B href "https://example.com/b"\n```\n');
  await page.goto('/specs/saved-addresses/requirements');
  const diagram = page.getByRole('img', { name: 'Diagram' });
  await expect(diagram).toContainText('API');
  await expect(diagram.locator('a')).toHaveCount(0);
  await diagram.getByText('Page').click();
  await expect(page).toHaveURL('/specs/saved-addresses/requirements');
});

test('a log shows only what it has', async ({ page, dashboard }) => {
  await dashboard.write('shop', 'specs/checkout-redesign/Implementation Logs/task-9.md', '# Implementation Log: Task 9\n\n**Summary:** Odd log\n\n**Timestamp:** 2026-01-06T10:00:00.000Z\n**Log ID:** 99\n\n## Artifacts\n\n### API Endpoints\n\n#### /health\n- **Purpose:** Says that it runs\n\n### Functions\n\n#### total\n- **Purpose:** Adds up\n');
  await page.goto('/logs');
  await page.getByRole('link', { name: 'Odd log' }).click();
  const panel = page.getByRole('complementary', { name: 'Log of task 9' });
  await expect(panel).toContainText('Says that it runs');
  await expect(panel).toContainText('/health');
  await expect(panel).not.toContainText('undefined');
  await expect(panel).not.toContainText('Private');
});

test('the logs of a spec with a name that JavaScript knows too', async ({ page, dashboard }) => {
  await dashboard.write('shop', 'specs/constructor/Implementation Logs/task-9.md', '# Implementation Log: Task 9\n\n**Summary:** Named like that\n\n**Timestamp:** 2026-01-06T10:00:00.000Z\n**Log ID:** 99\n\n## Files Created\n- src/odd.ts\n');
  await page.goto('/specs/constructor/logs');
  await page.getByRole('link', { name: 'Named like that' }).click();
  await expect(page.getByRole('complementary', { name: 'Log of task 9' })).toContainText('src/odd.ts');
});

test('a log with 3,000 files opens at once', async ({ page, dashboard }) => {
  const files = Array.from({ length: 3000 }, (_, i) => `- src/generated/file-${i}.ts`).join('\n');
  await dashboard.write('shop', 'specs/checkout-redesign/Implementation Logs/task-9.md', `# Implementation Log: Task 9\n\n**Summary:** Generated code\n\n**Timestamp:** 2026-01-06T10:00:00.000Z\n**Log ID:** 99\n\n## Files Created\n${files}\n`);
  await page.goto('/logs');
  await page.getByRole('link', { name: 'Generated code' }).click();
  const panel = page.getByRole('complementary', { name: 'Log of task 9' });
  await expect(panel).toContainText('src/generated/file-0.ts', { timeout: 2_000 });
  await panel.getByRole('button', { name: 'Show all 3000' }).click();
  await expect(panel.getByText('src/generated/file-2999.ts')).toBeAttached({ timeout: 3_000 });
});

test.describe('a document that nobody may read', () => {
  test.skip(process.platform === 'win32', 'Windows has no such permissions');
  const problem = (page: Page) => page.getByRole('tabpanel').getByRole('alert');

  for (const [file, address, text, missing] of [
    ['steering/product.md', '/steering/product', 'Acme sells home goods.', 'Product not written yet'],
    ['specs/checkout-redesign/requirements.md', '/specs/checkout-redesign/requirements', 'This feature makes checkout fast', 'Requirements not written yet'],
  ] as const) test.describe(file, () => {
    test.use({ allowErrors: file.startsWith('steering') ? [/500/] : [] });

    test('does not look as if it was not written yet', async ({ page, dashboard }) => {
      const path = dashboard.path('shop', ...file.split('/'));
      await chmod(path, 0);
      await page.goto(address);
      await expect(problem(page)).toContainText('The document cannot be read right now');
      await expect(page.getByText(missing)).toHaveCount(0);
      await chmod(path, 0o644);
      await problem(page).getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByText(text)).toBeVisible();
      await expect(problem(page)).toHaveCount(0);
    });
  });

  test('leaves the rest of its spec as it is, and an open editor', async ({ page, dashboard }) => {
    const path = (doc: string) => dashboard.path('shop', 'specs', 'checkout-redesign', `${doc}.md`);
    await page.goto('/specs/checkout-redesign/design');
    await page.getByRole('button', { name: 'Edit' }).click();
    const field = page.getByRole('textbox', { name: 'Markdown of Design' });
    await field.pressSequentially('X');
    await chmod(path('design'), 0);
    // Another change, so that the page reads all of them again
    await dashboard.write('shop', 'specs/checkout-redesign/requirements.md', '# Changed\n');
    await expect(problem(page)).toBeVisible();
    await expect(field).toHaveValue(/^X/);
    await chmod(path('design'), 0o644);
    await problem(page).getByRole('button', { name: 'Try again' }).click();
    await expect(problem(page)).toHaveCount(0);
    await expect(field).toHaveValue(/^X/);

    await chmod(path('requirements'), 0);
    await page.goto('/specs/checkout-redesign/requirements');
    await expect(problem(page)).toBeVisible();
    await page.getByRole('tab', { name: 'Design' }).click();
    await expect(page.getByRole('article', { name: 'Design' })).toBeVisible();
    await expect(problem(page)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Tasks' }).click();
    await expect(page.getByRole('link', { name: 'Send the confirmation email' })).toBeVisible();
    await chmod(path('requirements'), 0o644);

    await chmod(path('tasks'), 0);
    await page.goto('/specs/checkout-redesign/tasks');
    await expect(problem(page)).toBeVisible();
    await expect(page.getByText('No tasks')).toHaveCount(0);
    await chmod(path('tasks'), 0o644);
    await problem(page).getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('link', { name: 'Send the confirmation email' })).toBeVisible();
  });
});
