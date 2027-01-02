import { rm, writeFile } from 'node:fs/promises';
import { expect, test } from './vscode';

test('an old undo leaves the decision of somebody else alone and says why', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Reject: Gift cards: design' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('Too simple');
  await input.press('Enter');
  const notice = (text: string) => page.locator('.notification-list-item').filter({ hasText: text });
  await expect(notice('Rejected: Gift cards: design')).toBeVisible();
  // As the dashboard or another window writes it, after it has taken back the first decision
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { status: 'approved', response: 'Approved via dashboard', respondedAt: new Date().toISOString() });
  const before = await workspace.stored('gift-cards', 'approval_2_gift');

  await notice('Rejected: Gift cards: design').getByRole('button', { name: 'Undo' }).click();
  await expect(notice('This review has changed since then')).toBeVisible();
  expect(await workspace.stored('gift-cards', 'approval_2_gift')).toEqual(before);
});

test('a decision waits for another program that is saving one, and does not replace it', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Reject: Gift cards: design' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('Too simple');
  // The dashboard is in the middle of its change
  const lock = workspace.path('approvals/changes.lock');
  await writeFile(lock, JSON.stringify({ pid: 1, host: 'dashboard', token: 'x' }));
  await input.press('Enter');
  await expect(input).toBeHidden();
  await page.waitForTimeout(1000);
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('pending');
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { status: 'approved', response: 'Approved via dashboard', respondedAt: new Date().toISOString() });
  const before = await workspace.stored('gift-cards', 'approval_2_gift');
  await rm(lock);

  await expect(page.locator('.notification-list-item').filter({ hasText: 'This review already has a decision' })).toBeVisible();
  expect(await workspace.stored('gift-cards', 'approval_2_gift')).toEqual(before);
});
