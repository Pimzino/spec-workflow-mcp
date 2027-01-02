import { expect, test } from './vscode';

test('an old undo leaves the decision of somebody else alone and says why', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Reject: Gift cards: design' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('Too simple');
  await input.press('Enter');
  const notice = page.locator('.notification-list-item');
  await expect(notice).toContainText('Rejected: Gift cards: design');
  // As the dashboard or another window writes it, after it has taken back the first decision
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { status: 'approved', response: 'Approved via dashboard', respondedAt: new Date().toISOString() });
  const before = await workspace.stored('gift-cards', 'approval_2_gift');

  await notice.getByRole('button', { name: 'Undo' }).click();
  await expect(notice).toContainText('This review has changed since then');
  expect(await workspace.stored('gift-cards', 'approval_2_gift')).toEqual(before);
});
