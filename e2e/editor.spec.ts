import { expect, test } from './helpers/test';

const file = 'specs/saved-addresses/requirements.md';
const source = '# Notes\r\n\r\nKeep 1 < 2, <T>, [~] and `a\\_b`.\r\n\r\n- [~] 1\\. Blocked\r\nLast line';

test.beforeEach(async ({ dashboard }) => dashboard.write('shop', file, source));

const open = async (page: import('@playwright/test').Page) => {
  await page.goto('/specs/saved-addresses/requirements');
  await page.getByRole('button', { name: 'Edit' }).click();
  return page.getByRole('textbox', { name: 'Markdown of Requirements' });
};

test('changes only what was edited', async ({ page, dashboard }) => {
  const field = await open(page);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await field.press('Control+End');
  await field.pressSequentially(' more');
  await expect(page.getByRole('region', { name: 'Preview' })).toContainText('Last line more');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Saved: Requirements')).toBeVisible();
  expect(await dashboard.read('shop', file)).toBe(`${source} more`);

  // The next save starts from the version that was just written
  await field.pressSequentially('!');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => dashboard.read('shop', file)).toBe(`${source} more!`);
});

test('formats the selection and can undo it', async ({ page }) => {
  const field = await open(page);
  await field.press('Control+End');
  await field.press('Shift+Home');
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(field).toHaveValue(/\*\*Last line\*\*$/);
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue(/[^*]Last line$/);
  await page.getByRole('button', { name: 'Mermaid diagram' }).click();
  await expect(page.getByRole('region', { name: 'Preview' }).getByRole('img', { name: 'Diagram' })).toBeVisible();
});

test('warns before unsaved text is lost', async ({ page }) => {
  const field = await open(page);
  await field.pressSequentially('X');
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue(/X/);
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL('/tasks');
});

test.describe('when the file changes on disk', () => {
  // A refused save is answered with 409, which the browser logs
  test.use({ allowErrors: [/409/] });

  test('never overwrites it silently', async ({ page, dashboard }) => {
    const field = await open(page);
    // Hold back the live update, so that only the server can notice
    await page.routeWebSocket(/./, () => undefined);
    await field.press('Control+End');
    await field.pressSequentially(' mine');
    await dashboard.write('shop', file, '# From the agent\n');
    await page.keyboard.press('Control+s');
    const dialog = page.getByRole('dialog', { name: 'The file changed on disk' });
    await expect(dialog).toContainText('From the agent');
    expect(await dashboard.read('shop', file)).toBe('# From the agent\n');

    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(field).toHaveValue(/mine$/);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await dialog.getByRole('button', { name: 'Overwrite with my text' }).click();
    await expect.poll(() => dashboard.read('shop', file)).toContain('Last line mine');
  });

  test('says so while someone types', async ({ page, dashboard }) => {
    const field = await open(page);
    await field.pressSequentially('X');
    await dashboard.write('shop', file, '# From the agent\n');
    await page.getByRole('alert').getByRole('button', { name: 'Compare' }).click();
    await page.getByRole('button', { name: 'Use the version on disk' }).click();
    await expect(field).toHaveValue('# From the agent\n');
    expect(await dashboard.read('shop', file)).toBe('# From the agent\n');
  });

  test('follows it while nothing was typed', async ({ page, dashboard }) => {
    const field = await open(page);
    await dashboard.write('shop', file, '# From the agent\n');
    await expect(field).toHaveValue('# From the agent\n');
  });
});

test('writes a steering document that did not exist', async ({ page, dashboard }) => {
  await page.goto('/steering/tech');
  await page.getByRole('button', { name: 'Write document' }).click();
  await page.getByRole('textbox', { name: 'Markdown of Technology' }).fill('# Technology\n');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved: Technology')).toBeVisible();
  expect(await dashboard.read('shop', 'steering/tech.md')).toBe('# Technology\n');
  await expect(page.getByText('2 of 3 documents written')).toBeVisible();
});

test('keeps archived documents read-only', async ({ page }) => {
  await page.goto('/specs');
  await page.getByRole('button', { name: 'Actions for Saved addresses' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByText('Archived: Saved addresses')).toBeVisible();
  await page.getByRole('tab', { name: /Archived/ }).click();
  await page.getByRole('link', { name: 'Saved addresses' }).click();
  await page.getByRole('tab', { name: 'Requirements' }).click();
  await expect(page.getByText('Archived, read-only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
});
