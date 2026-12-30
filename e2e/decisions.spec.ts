import type { Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { commentOn, expect, test } from './helpers/test';

const statuses = (dashboard: Dashboard) => Promise.all(['steering', 'gift-cards', 'order-tracking'].map(async (spec) => (await dashboard.approval('shop', spec)).status));
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const openOldest = async (page: Page) => {
  await page.goto('/reviews');
  await page.getByRole('link', { name: 'Open oldest review' }).click();
  await expect(page.locator('.doc h1')).toHaveText('Product');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
};

// A decision only ever applies to a document that has been on screen
for (const pause of [0, 80, 150, 300, 450]) {
  test(`two clicks ${pause} ms apart approve one document`, async ({ page, dashboard }) => {
    await openOldest(page);
    const box = (await page.getByRole('button', { name: 'Approve' }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(pause);
    await page.mouse.down();
    await page.mouse.up();
    await expect(title(page, 'Gift cards design')).toBeVisible();
    await page.waitForTimeout(700);
    expect(await statuses(dashboard)).toEqual(['approved', 'pending', 'pending']);
  });
}

test('holding the key down approves one document', async ({ page, dashboard }) => {
  await openOldest(page);
  for (let i = 0; i < 60; i++) {
    await page.keyboard.down('a');
    await page.waitForTimeout(30);
  }
  await page.keyboard.up('a');
  expect(await statuses(dashboard)).toEqual(['approved', 'pending', 'pending']);
});

test('waits for the next document when the network is slow', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'gift-cards');
  await page.route(`**/approvals/${id}/content`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await openOldest(page);
  await page.keyboard.press('a');
  await expect(title(page, 'Gift cards design')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByRole('button', { name: 'Approve' })).toBeDisabled();
  await page.keyboard.press('a');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
  expect(await statuses(dashboard)).toEqual(['approved', 'pending', 'pending']);
});

test('does not approve a text that changed without being shown', async ({ page, dashboard }) => {
  // The live update never arrives
  await page.routeWebSocket(/./, () => undefined);
  await openOldest(page);
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('The document has changed')).toBeVisible();
  await expect(page.getByText('Acme sells cars now.')).toBeVisible();
  expect((await dashboard.approval('shop', 'steering')).status).toBe('pending');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'steering')).status).toBe('approved');
});

test.describe('the file changes on the way to the server', () => {
  // The browser logs the refusal
  test.use({ allowErrors: [/409/] });
  test('does not approve a text that changes after the last look at the file', async ({ page, dashboard }) => {
    await page.routeWebSocket(/./, () => undefined);
    await openOldest(page);
    await page.route('**/approvals/*/approve', async (route) => {
      await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
      await route.continue();
    }, { times: 1 });
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('The document has changed')).toBeVisible();
    await expect(page.getByText('Acme sells cars now.')).toBeVisible();
    await expect(title(page, 'Product steering document')).toBeVisible();
    expect((await dashboard.approval('shop', 'steering')).status).toBe('pending');
    await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect.poll(async () => (await dashboard.approval('shop', 'steering')).status).toBe('approved');
  });
});

test('a list decision leaves out what changed since it was read', async ({ page, dashboard }) => {
  await page.routeWebSocket(/./, () => undefined);
  await openOldest(page);
  await page.waitForTimeout(1000);
  await page.getByRole('link', { name: 'Reviews', exact: true }).first().click();
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  const approveAll = async (count: number) => {
    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('dialog', { name: `Approve the selected documents (${count})?` }).getByRole('button', { name: 'Approve' }).click();
  };
  await approveAll(3);
  await expect(page.getByText('Documents approved: 2')).toBeVisible();
  await expect(page.getByText('The document has changed')).toBeVisible();
  expect(await statuses(dashboard)).toEqual(['pending', 'approved', 'approved']);
  // The new text has not been read yet, so asking again does not help
  await approveAll(1);
  await expect(page.getByText('Documents approved: 0')).toBeVisible();
  expect((await dashboard.approval('shop', 'steering')).status).toBe('pending');

  await page.getByRole('link', { name: 'Open oldest review' }).click();
  await expect(page.getByText('Acme sells cars now.')).toBeVisible();
  await page.waitForTimeout(1000);
  await page.getByRole('link', { name: 'Reviews', exact: true }).first().click();
  await approveAll(1);
  await expect.poll(() => statuses(dashboard)).toEqual(['approved', 'approved', 'approved']);
});

test('a review of a steering document follows its file', async ({ page, dashboard }) => {
  await openOldest(page);
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  await expect(page.getByText('Acme sells cars now.')).toBeVisible();
});

test('a list decision names the documents, and one long key press does not confirm it', async ({ page, dashboard }) => {
  await page.goto('/reviews');
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(30);
  }
  await page.keyboard.up('Enter');
  const dialog = page.getByRole('dialog', { name: 'Approve the selected documents (3)?' });
  await expect(dialog).toContainText('Gift cards design');
  await expect(dialog).toContainText('Product steering document');
  expect(await statuses(dashboard)).toEqual(['pending', 'pending', 'pending']);
});

test('the second half of a double click does not confirm a dialog', async ({ page, dashboard }) => {
  await openOldest(page);
  await page.keyboard.press('x');
  await page.getByRole('textbox', { name: 'Reason' }).fill('Too early');
  const reject = page.getByRole('dialog').getByRole('button', { name: 'Reject' });
  await expect(reject).toBeEnabled();
  await reject.dispatchEvent('click', { detail: 2 });
  await page.waitForTimeout(500);
  expect(await statuses(dashboard)).toEqual(['pending', 'pending', 'pending']);
  await reject.click();
  await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'pending', 'pending']);
});

test('approving a list warns about unsent comments and undo brings them back', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await page.goto(`/reviews/${id}`);
  await commentOn(page, 'within 500 ms', 'On which device?');
  await page.goto('/reviews');
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Unsent comments: 1');
  await dialog.getByRole('button', { name: 'Approve and discard' }).click();
  await expect(page.getByText('Documents approved: 3')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('row')).toHaveCount(4);
  await page.goto(`/reviews/${id}`);
  await expect(page.locator('article[id^="note-"]')).toContainText('On which device?');
});
