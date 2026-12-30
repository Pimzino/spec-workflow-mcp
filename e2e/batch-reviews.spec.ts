import { expect, test } from './helpers/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/reviews');
  await expect(page.getByRole('row')).toHaveCount(4);
});

const bar = (page: import('@playwright/test').Page) => page.getByRole('group', { name: 'Selected rows' });

test('selects reviews, counts them and offers the batch actions', async ({ page }) => {
  await expect(bar(page)).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Select Order tracking requirements' }).check();
  await page.getByRole('checkbox', { name: 'Select Gift cards design' }).check();
  await expect(bar(page).getByText('2 selected')).toBeVisible();
  await expect(bar(page).getByRole('button', { name: 'Approve' })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: 'Reject' })).toBeVisible();
  await bar(page).getByRole('button', { name: 'Clear selection' }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
});

test('approves all of them and can undo it', async ({ page, dashboard }) => {
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await expect(bar(page).getByText('3 selected')).toBeVisible();
  await bar(page).getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog', { name: 'Approve the selected documents (3)?' }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Documents approved: 3')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No pending reviews' })).toBeVisible();
  expect((await dashboard.approval('shop', 'gift-cards')).status).toBe('approved');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('row')).toHaveCount(4);
  expect((await dashboard.approval('shop', 'gift-cards')).status).toBe('pending');
});

test('asks for a reason before it rejects', async ({ page, dashboard }) => {
  await page.getByRole('checkbox', { name: 'Select Gift cards design' }).check();
  await bar(page).getByRole('button', { name: 'Reject' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reject the selected documents (1)?' });
  await expect(dialog.getByRole('button', { name: 'Reject' })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Wrong direction');
  await dialog.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByText('Documents rejected: 1')).toBeVisible();
  expect(await dashboard.approval('shop', 'gift-cards')).toMatchObject({ status: 'rejected', response: 'Wrong direction' });
});
