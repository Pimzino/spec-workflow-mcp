import type { Page } from '@playwright/test';
import { seedShop } from './helpers/seed';
import { commentOn, expect, test } from './helpers/test';

const notes = 'article[id^="note-"]';
let other: string;

/** A second project with the same specs and the same review IDs, as after a copy of the folder. */
test.beforeEach(async ({ page, dashboard }) => {
  await seedShop(dashboard, 'other');
  other = await dashboard.addProject('other');
  await page.goto('/reviews');
  await expect(page.getByRole('row')).toHaveCount(4);
});

async function choose(page: Page, projectId: string) {
  await page.getByTestId('project-dropdown-toggle').click();
  await page.getByTestId(`project-dropdown-item-${projectId}`).click();
  await expect(page.getByRole('row')).toHaveCount(4);
}
const shop = (page: Page) => page.evaluate(() => localStorage.getItem('spec-workflow-current-project')!);

test('what is written about a review stays in its project', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  const first = await shop(page);
  const review = page.getByRole('row').getByRole('link', { name: 'Order tracking requirements' });
  await review.click();
  await commentOn(page, 'within 500 ms', 'On which device?');
  await page.getByRole('button', { name: 'General comment' }).click();
  await page.getByRole('textbox', { name: 'Your comment' }).fill('Half a thought');
  await page.getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('textbox', { name: 'Reason' }).fill('Not now');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  await page.goto('/reviews');
  await choose(page, other);
  await review.click();
  await expect(page).toHaveURL(`/reviews/${id}`);
  await expect(page.locator('.doc h1')).toBeVisible();
  await expect(page.locator(notes)).toHaveCount(0);
  await expect(page.getByText('Half a thought')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByRole('textbox', { name: 'Reason' })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Reason' }).fill('Wrong project');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect.poll(async () => (await dashboard.approval('other', 'order-tracking')).status).toBe('rejected');
  expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');

  await page.goto('/reviews');
  await page.getByTestId('project-dropdown-toggle').click();
  await page.getByTestId(`project-dropdown-item-${first}`).click();
  await expect(page.getByRole('row')).toHaveCount(4);
  await review.click();
  await expect(page.locator(notes)).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Your comment' })).toHaveValue('Half a thought');
});

test('a review in every project reaches the inbox', async ({ page }) => {
  const inbox = page.getByRole('button', { name: /^Notifications/ });
  await inbox.click();
  await expect(page.getByText('Order tracking requirements').last()).toBeVisible();
  await page.keyboard.press('Escape');
  const stored = () => page.evaluate(() => new Set((JSON.parse(localStorage.getItem('swm:inbox') ?? '[]') as { projectId: string }[]).map((item) => item.projectId)).size);
  expect(await stored()).toBe(1);
  await choose(page, other);
  await expect.poll(stored).toBe(2);
});

test('a filter for one project does not hide the rows of another', async ({ page }) => {
  await page.goto('/reviews?spec=gift-cards');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.goto('/reviews?spec=gift-cards&sort=age');
  await page.getByRole('columnheader', { name: 'Document' }).getByRole('button').click();
  await expect.poll(() => page.evaluate(() => Object.entries(localStorage).filter(([key, value]) => key.endsWith('reviews:view') && String(value).includes('gift-cards')).length)).toBe(1);
  await choose(page, other);
  await expect(page.getByRole('row').getByRole('link', { name: 'Order tracking requirements' })).toBeVisible();
});

test('shows an image from the assets folder of a spec', async ({ page, dashboard }) => {
  await dashboard.write('shop', 'specs/order-tracking/assets/flow.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>');
  await dashboard.write('shop', 'specs/order-tracking/design.md', '# Design\n\n![Flow](./assets/flow.svg)\n');
  await page.goto('/specs/order-tracking/design');
  const image = page.getByRole('img', { name: 'Flow' });
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(40);
});
