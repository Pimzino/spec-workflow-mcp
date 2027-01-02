import { expect, readClipboard, test } from './helpers/test';

const tasksFile = 'specs/checkout-redesign/tasks.md';

test('follows the tasks of a spec', async ({ page, dashboard }) => {
  await page.goto('/specs');
  await page.getByRole('link', { name: 'Checkout redesign' }).click();
  await page.getByRole('tab', { name: 'Tasks' }).click();
  await expect(page.getByRole('rowheader', { name: 'Phase 1: Foundation' }).or(page.getByText('Phase 1: Foundation'))).toBeVisible();

  await page.getByRole('button', { name: 'Current task: 2' }).click();
  const panel = page.getByRole('complementary', { name: 'Task 2' });
  await expect(panel).toContainText('Validate card details');
  await expect(panel).toContainText('src/shared/form.ts');
  await expect(panel).toContainText('Role');
  await expect(page).toHaveURL(/tasks\?task=2$/);

  await panel.getByRole('button', { name: 'Status of task 2: In progress' }).click();
  await page.getByRole('menuitemradio', { name: 'Done' }).click();
  await expect(panel.getByRole('button', { name: 'Status of task 2: Done' })).toBeVisible();
  await expect.poll(() => dashboard.read('shop', tasksFile)).toContain('- [x] 2. Build the payment form');
  // The person who changed it needs no message about it
  await expect(page.getByRole('region', { name: 'Messages' }).locator('p')).toHaveCount(0);

  await page.getByRole('link', { name: 'Send the confirmation email' }).click();
  await expect(page.getByRole('complementary', { name: 'Task 3' })).toContainText('Use the shared template');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Task 3' })).toHaveCount(0);
});

test('blocks a task with a reason', async ({ page, dashboard }) => {
  await page.goto('/tasks?spec=checkout-redesign');
  await page.getByRole('button', { name: 'Status of task 3: To do' }).click();
  await page.getByRole('menuitemradio', { name: 'Blocked' }).click();
  await page.getByRole('textbox', { name: 'Reason (optional)' }).fill('Waiting for the mail server');
  await page.getByRole('button', { name: 'Mark as blocked' }).click();
  await expect(page.getByRole('button', { name: 'Status of task 3: Blocked' })).toBeVisible();
  await expect.poll(() => dashboard.read('shop', tasksFile)).toContain('_Blocked: Waiting for the mail server_');
  await page.goto('/');
  await page.getByRole('link', { name: /Blocked tasks/ }).click();
  await expect(page.getByRole('link', { name: 'Send the confirmation email' })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2);
});

test('moves a card on the board with the mouse', async ({ page, dashboard }) => {
  await page.goto('/tasks?spec=checkout-redesign');
  await page.getByText('Board', { exact: true }).click();
  const card = (await page.getByTestId('task-card-4').boundingBox())!;
  const target = (await page.getByRole('region', { name: 'In progress' }).boundingBox())!;
  await page.mouse.move(card.x + 20, card.y + card.height - 8);
  await page.mouse.down();
  await page.mouse.move(target.x + 60, target.y + 60, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByRole('region', { name: 'In progress' }).getByTestId('task-card-4')).toBeVisible();
  await expect.poll(() => dashboard.read('shop', tasksFile)).toContain('- [-] 4. Write the end-to-end tests');
});

test.describe('the clipboard', () => {
  test.use({ permissions: readClipboard });
  test.skip(({ browserName }) => browserName === 'webkit', 'It reads the clipboard');
  test('copies the prompt', async ({ page }) => {
    await page.goto('/tasks?spec=checkout-redesign&task=2');
    await page.getByRole('button', { name: 'Copy prompt' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Role: Developer | Task: Build the form | Success: Tests pass');
    await page.getByRole('button', { name: 'Actions for 3. Send the confirmation email' }).click();
    await page.getByRole('menuitem', { name: 'Copy prompt' }).click();
    await expect(page.getByText('Prompt of task 3 copied')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Please work on task 3 for spec "checkout-redesign"');
  });
});

test('shows a change the agent makes', async ({ page, dashboard }) => {
  await page.goto('/tasks?spec=checkout-redesign');
  await expect(page.getByRole('button', { name: 'Status of task 2: In progress' })).toBeVisible();
  const source = await dashboard.read('shop', tasksFile);
  await dashboard.write('shop', tasksFile, source.replace('- [-] 2.', '- [x] 2.'));
  await expect(page.getByRole('button', { name: 'Status of task 2: Done' })).toBeVisible();
  await expect(page.getByText('Checkout redesign: 2 of 4 tasks done')).toBeVisible();
});

test('opens the log of a task from the address the MCP tools hand out', async ({ page }) => {
  await page.goto('/logs?spec=checkout-redesign&task=1');
  await page.getByRole('link', { name: 'Created the order tables' }).click();
  const panel = page.getByRole('complementary', { name: 'Log of task 1' });
  await expect(panel).toContainText('POST /api/orders');
  await expect(panel).toContainText('src/schema.ts');
  // The search looks into the artifacts too
  await page.getByRole('searchbox').fill('routes.ts');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('searchbox').fill('nothing like this');
  await expect(page.getByText('No results for these filters')).toBeVisible();
});
