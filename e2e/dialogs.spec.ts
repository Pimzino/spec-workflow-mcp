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
