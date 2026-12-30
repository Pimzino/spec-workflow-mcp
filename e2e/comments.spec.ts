import type { Page } from '@playwright/test';
import { commentOn, expect, test } from './helpers/test';

const notes = 'article[id^="note-"]';
const field = (page: Page) => page.getByRole('textbox', { name: 'Your comment' });
const file = 'specs/order-tracking/requirements.md';

/** Selects text and opens the comment field, without saving. */
async function startComment(page: Page, text: string, typed: string) {
  await page.locator('.doc').evaluate((doc, wanted) => {
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const at = node.data.indexOf(wanted);
      if (at >= 0) return getSelection()?.setBaseAndExtent(node, at, node, at + wanted.length);
    }
    throw new Error(`"${wanted}" is not in the document`);
  }, text);
  await page.getByRole('button', { name: /^Comment( ?c)?$/ }).click();
  await field(page).fill(typed);
}

test.beforeEach(async ({ page, dashboard }) => {
  await page.goto(`/reviews/${(await dashboard.approval('shop', 'order-tracking')).id}`);
  await page.locator('.doc h1').waitFor();
});

test('a comment keeps its text when the agent changes the file meanwhile', async ({ page, dashboard }) => {
  await startComment(page, 'within 500 ms', 'On which device?');
  await dashboard.write('shop', file, `# New first line\n\nAnd a new paragraph.\n\n${await dashboard.read('shop', file)}`);
  await expect(page.getByText('And a new paragraph.')).toBeVisible();
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.locator('mark')).toHaveText('within 500 ms');
  await page.getByRole('button', { name: 'Request changes 1' }).click();
  await page.getByRole('button', { name: 'Send to agent' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'order-tracking')).comments?.[0]?.selectedText).toBe('within 500 ms');
  const [comment] = (await dashboard.approval('shop', 'order-tracking')).comments!;
  expect((await dashboard.read('shop', file)).slice(comment!.startOffset, comment!.endOffset)).toBe('within 500 ms');
});

test('a comment on text that is gone still says what it was about', async ({ page, dashboard }) => {
  await startComment(page, 'within 500 ms', 'On which device?');
  await dashboard.write('shop', file, '# Rewritten\n\nNothing is the same.\n');
  await expect(page.getByText('Nothing is the same.')).toBeVisible();
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.locator(notes)).toContainText('within 500 ms');
});

test('two windows add to the same list of comments', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator('.doc h1').waitFor();
  await commentOn(page, 'within 500 ms', 'First window');
  await expect(other.locator(notes)).toContainText('First window');
  await commentOn(other, 'explain how to fix it', 'Second window');
  await expect(page.locator(notes)).toHaveCount(2);
  await page.reload();
  await expect(page.locator(notes)).toHaveCount(2);
});

test('a half-typed comment is still there after another review and a reload', async ({ page }) => {
  await startComment(page, 'within 500 ms', 'On which dev');
  await page.keyboard.press('Tab');
  await page.getByRole('link', { name: /Gift cards design/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gift cards design' })).toBeVisible();
  await expect(field(page)).toHaveCount(0);
  await page.goBack();
  await expect(field(page)).toHaveValue('On which dev');
  await page.reload();
  await expect(field(page)).toHaveValue('On which dev');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(page.locator('mark')).toHaveText('within 500 ms');
});

test('asks before it drops a half-typed comment', async ({ page }) => {
  await startComment(page, 'within 500 ms', 'On which device?');
  await page.keyboard.press('Escape');
  const dialog = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(field(page)).toHaveValue('On which device?');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await expect(field(page)).toHaveCount(0);
});

test('asks also where the comment field is a dialog', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await startComment(page, 'within 500 ms', 'On which device?');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Keep editing' }).click();
  await expect(field(page)).toHaveValue('On which device?');
});

test('a half-typed comment is sent along with the change request', async ({ page, dashboard }) => {
  await startComment(page, 'within 500 ms', 'On which device?');
  await page.getByRole('button', { name: 'Request changes 1' }).click();
  await page.getByRole('button', { name: 'Send to agent' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'order-tracking')).comments?.map(({ comment }) => comment)).toEqual(['On which device?']);
});

test('undo brings back the note of a change request', async ({ page }) => {
  await page.getByRole('button', { name: 'Request changes' }).click();
  await page.getByRole('textbox', { name: 'What should change?' }).fill('Name the audience');
  await page.getByRole('button', { name: 'Send to agent' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toBeVisible();
  await expect(page.locator(notes)).toContainText('Name the audience');
});

test('a typed reason survives closing the dialog and an undo', async ({ page }) => {
  await page.getByRole('button', { name: 'Reject' }).click();
  const reason = page.getByRole('textbox', { name: 'Reason' });
  await reason.fill('Out of scope');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(reason).toHaveValue('Out of scope');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toBeVisible();
  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(reason).toHaveValue('Out of scope');
});
