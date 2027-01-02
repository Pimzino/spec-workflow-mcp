import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';

const SHOTS = join(import.meta.dirname, '..', 'test-results', 'support-reminder');
const DAY = 86_400_000;
const START = new Date('2026-03-02T09:00:00Z').getTime();

const reminder = (page: Page) => page.getByRole('complementary', { name: 'Enjoying Spec Workflow?' });

/** Waits until the reminder has slid in and the page has loaded. The grey bars of a loading page never finish: their animation ends when they go. */
async function shoot(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await page.screenshot({ path: join(SHOTS, name) });
}

/** Opens the dashboard as if it were `days` after the first visit. */
async function visit(page: Page, days: number) {
  await page.clock.setFixedTime(START + days * DAY);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
}

test('the support reminder waits two weeks, comes back every two months, waits half a year after a donation and can be turned off', async ({ page, context }) => {
  // The donation page opens in a new tab. The test never reaches the real site.
  await context.route('https://buymeacoffee.com/**', (route) => route.fulfill({ body: 'coffee' }));

  await visit(page, 0);
  await expect(reminder(page)).toBeHidden();
  await shoot(page, '1-first-run-hidden.png');
  await visit(page, 13);
  await expect(reminder(page)).toBeHidden();

  await visit(page, 14);
  await expect(reminder(page)).toBeVisible();
  // It blocks nothing: the page behind it still works
  await page.getByRole('link', { name: 'Reviews' }).first().click();
  await expect(page).toHaveURL(/\/reviews$/);
  await expect(reminder(page)).toBeVisible();
  await shoot(page, '2-due-desktop-light.png');

  await reminder(page).getByRole('button', { name: 'Maybe later' }).click();
  await expect(reminder(page)).toBeHidden();
  await visit(page, 14 + 59);
  await expect(reminder(page)).toBeHidden();

  await page.emulateMedia({ colorScheme: 'dark' });
  await visit(page, 14 + 60);
  await expect(reminder(page)).toBeVisible();
  await shoot(page, '3-due-desktop-dark.png');
  // The donate button is the same link as the one in the sidebar, and it counts as an answer
  const donate = reminder(page).getByRole('link', { name: 'Buy me a coffee' });
  await expect(donate).toHaveAttribute('href', await page.getByRole('link', { name: 'Support this project' }).getAttribute('href') ?? '');
  const tab = context.waitForEvent('page');
  await donate.click();
  expect((await tab).url()).toBe('https://buymeacoffee.com/pimzino');
  await expect(reminder(page)).toBeHidden();

  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page, 14 + 60 + 179);
  await expect(reminder(page)).toBeHidden();
  await visit(page, 14 + 60 + 180);
  await expect(reminder(page)).toBeInViewport({ ratio: 1 });
  await shoot(page, '4-due-phone.png');
  await reminder(page).getByRole('button', { name: "Don't show again" }).click();
  await expect(reminder(page)).toBeHidden();
  await visit(page, 14 + 60 + 180 + 3650);
  await expect(reminder(page)).toBeHidden();
  await shoot(page, '5-never-again-hidden.png');
});

test('a message stacks above the support reminder, and closing the reminder puts it off like "Maybe later"', async ({ page, dashboard }) => {
  await visit(page, 0);
  await visit(page, 20);
  await dashboard.requestApproval('shop', { spec: 'checkout-redesign', doc: 'design', title: 'Payment design', hoursAgo: 0 });
  const message = page.getByRole('region', { name: 'Messages' }).getByText('Payment design');
  await expect(message).toBeVisible();
  // The reminder is not part of the live region, so it is not read out as a message
  await expect(page.getByRole('region', { name: 'Messages' }).getByText('Enjoying Spec Workflow?')).toHaveCount(0);
  const toast = (await page.getByRole('region', { name: 'Messages' }).boundingBox())!;
  expect(toast.y + toast.height).toBeLessThanOrEqual((await reminder(page).boundingBox())!.y);
  await reminder(page).getByRole('button', { name: 'Close' }).click();
  await expect(reminder(page)).toBeHidden();
  await visit(page, 20 + 59);
  await expect(reminder(page)).toBeHidden();
  await visit(page, 20 + 60);
  await expect(reminder(page)).toBeVisible();
});
