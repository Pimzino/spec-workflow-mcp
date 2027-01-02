import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';

// Playwright hides scroll bars unless it is told not to
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH, ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('a menu that a password manager adds to a dialog does not give it scroll bars', async ({ page }) => {
  await page.goto('/automation');
  await page.getByRole('button', { name: 'New job' }).click();
  const dialog = page.getByRole('dialog', { name: 'New job' });
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));

  // Placed below the field in window coordinates, the way browser extensions do it
  const field = (await name.boundingBox())!;
  await dialog.evaluate((el, { x, y, width, height }) => {
    const menu = document.createElement('div');
    menu.dataset.testid = 'menu';
    menu.style.cssText = `position: fixed; left: ${x}px; top: ${y + height}px; width: ${width}px; height: 80px`;
    el.append(menu);
  }, field);

  const bars = await dialog.evaluate((el: HTMLElement) => [el.offsetWidth - el.clientWidth, el.offsetHeight - el.clientHeight]);
  expect(bars).toEqual([0, 0]);
  const menu = (await page.getByTestId('menu').boundingBox())!;
  expect(menu.x).toBeCloseTo(field.x, 0);
  expect(menu.y).toBeCloseTo(field.y + field.height, 0);
});

test('a dialog that is too tall scrolls, its scroll bar keeps it open and a click outside closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 400 });
  await page.goto('/automation');
  await page.getByRole('button', { name: 'New job' }).click();
  const dialog = page.getByRole('dialog', { name: 'New job' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Tidy up');

  const box = (await dialog.boundingBox())!;
  const x = box.x + box.width - 7;
  await page.mouse.move(x, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height, { steps: 5 });
  await page.mouse.up();
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Tidy up');

  await page.mouse.click(box.x - 50, box.y + 100);
  await expect(dialog).toBeHidden();
});

for (const hasTouch of [false, true]) test.describe(hasTouch ? 'with a finger' : 'with a mouse', () => {
  test.use({ hasTouch });

  test('a click next to a dialog gives the focus back and presses nothing below it', async ({ page }) => {
    await page.goto('/specs');
    const link = page.getByRole('link', { name: 'Gift cards' });
    const search = page.getByRole('combobox', { name: 'Search' });
    const field = page.getByRole('searchbox', { name: 'Search specs' });
    const tab = page.getByRole('tab', { name: 'Archived' });
    for (const below of [field, tab]) {
      const { x, y, height } = (await below.boundingBox())!;
      await link.focus();
      await page.keyboard.press('Control+k');
      await expect(search).toBeFocused();
      await (hasTouch ? page.touchscreen.tap(x + 10, y + height / 2) : page.mouse.click(x + 10, y + height / 2));
      await expect(search).toHaveCount(0);
      await expect(link).toBeFocused();
      await expect(tab).toHaveAttribute('aria-selected', 'false');
    }
    // Without a dialog, they take the focus
    await field.click();
    await expect(field).toBeFocused();
  });
});

test('the search takes the keyboard when it opens again in the moment when it has faded out', async ({ page }) => {
  await page.goto('/specs');
  await expect(page.getByRole('link', { name: 'Gift cards' })).toBeVisible();
  const search = page.getByRole('combobox', { name: 'Search' });
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  // Long enough for the next step, however slow the computer is
  await page.evaluate(() => document.documentElement.style.setProperty('--quick', '10s'));
  await page.keyboard.press('Escape');
  // By hand, this moment is shorter than one frame
  const faded = await page.evaluate(() => {
    const fading = document.getAnimations().filter((animation) => (animation.effect as KeyframeEffect).target instanceof HTMLDialogElement);
    for (const animation of fading) animation.finish();
    dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    return fading.length;
  });
  expect(faded).toBeGreaterThan(0);
  await expect(search).toBeFocused();
  await page.keyboard.type('gift');
  await expect(search).toHaveValue('gift');
});

test.describe('a message while a dialog is open', () => {
  test.use({ allowErrors: [/ERR_CONNECTION_REFUSED|ERR_EMPTY|ERR_CONNECTION_RESET|WebSocket/] });
  const messages = (page: Page) => page.getByRole('region', { name: 'Messages' });

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 390, height: 500 }]) test(`can be read and dismissed, and keeps the dialog with its text: ${viewport.width} x ${viewport.height}`, async ({ page, dashboard }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto(`/reviews/${(await dashboard.approval('shop', 'order-tracking')).id}`);
    await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Reject' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reject' });
    const note = dialog.getByRole('textbox');
    await expect(note).toBeFocused();
    await note.fill('Too early');
    await dashboard.stop();
    for (const way of ['mouse', 'keyboard'] as const) {
      await dialog.getByRole('button', { name: 'Reject' }).click();
      await expect(messages(page)).toContainText('Your decision was not saved');
      await note.focus();
      const dismiss = messages(page).getByRole('button', { name: 'Dismiss' });
      if (way === 'mouse') {
        // Another try, with the same answer and the message still there
        await dialog.getByRole('button', { name: 'Reject' }).click();
        await expect(dialog.getByRole('button', { name: 'Reject' })).toBeEnabled();
        await expect(dismiss).toHaveCount(1);
        await note.focus();
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          await page.screenshot({ path: testInfo.outputPath(`refused-${viewport.width}-${viewport.height}-${colorScheme}.png`), animations: 'disabled' });
        }
        await dismiss.click();
      } else {
        for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
        await expect(dismiss).toBeFocused();
        await page.keyboard.press('Enter');
      }
      await expect(messages(page).locator('p')).toHaveCount(0);
      // Back to where it was: Tab leads from the note over both buttons to the message
      await expect(way === 'mouse' ? note : dialog.getByRole('button', { name: 'Reject' })).toBeFocused();
      await expect(note).toHaveValue('Too early');
    }
  });

  const archive = async (page: Page) => {
    await page.goto('/specs');
    await page.getByRole('button', { name: 'Actions for Saved addresses' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(messages(page)).toContainText('Archived: Saved addresses');
    return messages(page).getByRole('button', { name: 'Undo' });
  };
  const search = (page: Page) => page.getByRole('combobox', { name: 'Search' });
  const openSearch = async (page: Page) => {
    await page.keyboard.press('Control+k');
    await expect(search(page)).toBeFocused();
  };

  test('that came before the dialog can still undo', async ({ page, dashboard }) => {
    const undo = await archive(page);
    await openSearch(page);
    await page.keyboard.type('gift');
    await undo.click();
    await expect.poll(() => dashboard.exists('shop', 'specs/saved-addresses/requirements.md')).toBe(true);
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('gift');
  });

  test('gets the focus back from the search, and keeps it while another message goes', async ({ page, dashboard }) => {
    const undo = await archive(page);
    await dashboard.requestApproval('shop', { spec: 'gift-cards', doc: 'design', title: 'Second message', hoursAgo: 0 });
    await expect(messages(page)).toContainText('Second message');
    await page.getByRole('link', { name: 'Gift cards' }).focus();
    await undo.focus();
    await openSearch(page);
    await page.keyboard.press('Escape');
    await expect(search(page)).toHaveCount(0);
    await expect(undo).toBeFocused();
    // Its time goes on, although it was in the search for a moment
    await expect(messages(page)).not.toContainText('Second message');
    await expect(undo).toBeFocused();
  });

  test('leads to its page, and the search closes', async ({ page, dashboard }) => {
    await page.goto('/specs');
    // With the first list of reviews, which brings no messages
    await expect(page.getByRole('link', { name: 'Gift cards' })).toBeVisible();
    await openSearch(page);
    const id = await dashboard.requestApproval('shop', { spec: 'gift-cards', doc: 'design', title: 'Needs you', hoursAgo: 0 });
    await messages(page).getByRole('link', { name: 'Open review' }).click();
    await expect(page).toHaveURL(`/reviews/${id}`);
    await expect(search(page)).toHaveCount(0);
  });

  test('is added to a live region that is there, also when its dialog closes', async ({ page, dashboard }) => {
    await page.goto(`/reviews/${(await dashboard.approval('shop', 'order-tracking')).id}`);
    await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Reject' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reject' });
    await dialog.getByRole('textbox').fill('No');
    await page.locator('[aria-live]').evaluateAll((all) => all.forEach((one) => one.setAttribute('data-before', '')));
    await dialog.getByRole('button', { name: 'Reject' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-before]').getByText(/^Rejected/)).toBeVisible();
  });

  test('can be dismissed without moving the page', async ({ page, dashboard }) => {
    await dashboard.write('shop', 'specs/checkout-redesign/tasks.md', `# Tasks\n\n${Array.from({ length: 80 }, (_, i) => `- [ ] ${i + 1}. Job ${i + 1}\n`).join('')}`);
    await page.goto('/specs/checkout-redesign/tasks');
    await page.getByRole('button', { name: 'Status of task 1: To do' }).focus();
    const last = page.getByRole('link', { name: /^Job/ }).last();
    await last.scrollIntoViewIfNeeded();
    await dashboard.requestApproval('shop', { spec: 'gift-cards', doc: 'design', title: 'Needs you', hoursAgo: 0 });
    await messages(page).getByRole('button', { name: 'Dismiss' }).click();
    await expect(messages(page).locator('p')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Status of task 1: To do' })).toBeFocused();
    await expect(last).toBeInViewport();
  });
});

for (const { size, name, bar } of [
  { size: { width: 390, height: 844 }, name: 'customer_portal_frontend_service_monorepo_v2', bar: false },
  { size: { width: 320, height: 256 }, name: 'long_name_'.repeat(20), bar: true },
]) {
  test(`every button of a dialog can be reached with a name of ${name.length} characters`, async ({ page }) => {
    const job = { id: 'j', name, type: 'cleanup-specs', enabled: true, config: { daysOld: 90 }, schedule: '0 2 * * 0', createdAt: '2026-01-01T00:00:00Z' };
    await page.route('**/api/jobs', (route) => route.fulfill({ json: [job] }));
    await page.goto('/automation');
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete job' }).click();
    // The table has no menu in a small window
    await page.setViewportSize(size);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });

    // Only when even the title does not fit does the dialog scroll as a whole
    const own = await dialog.evaluate((el: HTMLElement) => [el.offsetWidth - el.clientWidth, el.offsetHeight - el.clientHeight]);
    expect(own).toEqual([bar ? 15 : 0, 0]);
    if (bar) {
      const box = (await dialog.boundingBox())!;
      const x = box.x + box.width - 7;
      await page.mouse.move(x, box.y + 40);
      await page.mouse.down();
      await page.mouse.move(x, box.y + box.height, { steps: 5 });
      await page.mouse.up();
    }
    for (const button of ['Cancel', 'Delete job']) await expect(dialog.getByRole('button', { name: button })).toBeInViewport({ ratio: 1 });
  });
}
