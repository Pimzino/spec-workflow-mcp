import type { Page } from '@playwright/test';
import { commentOn, expect, test } from './helpers/test';

const notes = (page: Page) => page.locator('article[id^="note-"]');
const field = (page: Page) => page.getByRole('textbox', { name: 'Your comment' });

/** The server takes the decision back at once, and its answer arrives with `release`. Live updates do not wait for it. */
async function holdUndo(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/approvals/batch/undo', async (route) => {
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  });
  return release;
}

/** Takes all the room that the browser gives to this page, so that nothing more can be stored. */
const fillStorage = (page: Page) =>
  page.evaluate(() => {
    for (let size = 2 ** 22, n = 0; size >= 1; n++) {
      try {
        localStorage.setItem(`full${n}`, 'x'.repeat(size));
      } catch {
        size /= 2;
      }
    }
  });

test('comments of a list decision come back to a review that is already open, next to new ones', async ({ page, dashboard }, testInfo) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await page.goto(`/reviews/${id}`);
  await commentOn(page, 'within 500 ms', 'On which device?');
  await page.getByRole('link', { name: 'Reviews', exact: true }).first().click();
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and discard' }).click();
  await expect(page.getByText('Documents approved: 3')).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(0);

  const release = await holdUndo(page);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('row').getByRole('link', { name: 'Order tracking requirements' }).click();
  await commentOn(page, 'explain how to fix it', 'In which language?');
  await expect(notes(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'General comment' }).click();
  await field(page).fill('And the aud');

  release();
  await expect(notes(page)).toHaveCount(2);
  await expect(notes(page).filter({ hasText: 'On which device?' })).toBeVisible();
  await expect(field(page)).toHaveValue('And the aud');
  await page.screenshot({ path: testInfo.outputPath('back.png'), animations: 'disabled' });
  await page.reload();
  await expect(notes(page)).toHaveCount(2);
  await expect(field(page)).toHaveValue('And the aud');
  await page.getByRole('button', { name: 'Request changes 3' }).click();
  await page.getByRole('button', { name: 'Send to agent' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'order-tracking')).comments?.map(({ comment }) => comment).sort()).toEqual(['And the aud', 'In which language?', 'On which device?']);
});

for (const typed of ['', 'My new reason']) {
  test(`a rejection that is undone gives back its comments and its reason${typed && ', unless there is a new one'}`, async ({ page, dashboard }) => {
    await page.goto(`/reviews/${(await dashboard.approval('shop', 'order-tracking')).id}`);
    await commentOn(page, 'within 500 ms', 'On which device?');
    await page.getByRole('button', { name: 'Reject' }).click();
    const reason = page.getByRole('textbox', { name: 'Reason' });
    await reason.fill('Out of scope');
    await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toHaveCount(0);

    const release = await holdUndo(page);
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('link', { name: /Order tracking requirements/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toBeVisible();
    await page.getByRole('button', { name: 'Reject' }).click();
    await expect(reason).toHaveValue('');
    await reason.fill(typed);

    release();
    await expect(notes(page)).toContainText('On which device?');
    await expect(reason).toHaveValue(typed || 'Out of scope');
  });
}

test('an undo takes nothing away that was typed in the meantime and could not be stored', async ({ page, dashboard }) => {
  await page.goto(`/reviews/${(await dashboard.approval('shop', 'order-tracking')).id}`);
  await page.getByRole('button', { name: 'Reject' }).click();
  const reason = page.getByRole('textbox', { name: 'Reason' });
  await reason.fill('Out of scope');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toHaveCount(0);

  const release = await holdUndo(page);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('link', { name: /Order tracking requirements/ }).click();
  await page.getByRole('button', { name: 'Reject' }).click();
  await reason.fill('My new');
  await page.keyboard.press('Escape');
  await fillStorage(page);
  await commentOn(page, 'within 500 ms', 'On which device?');
  await page.getByRole('button', { name: 'Reject' }).click();
  await reason.fill('My new and much longer reason');

  const reloaded = page.waitForResponse('**/approvals');
  release();
  await reloaded; // The page asks for the list after it has given back what was there
  await expect(reason).toHaveValue('My new and much longer reason');
  await expect(notes(page)).toContainText('On which device?');
});
