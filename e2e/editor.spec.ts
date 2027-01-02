import { utimes } from 'node:fs/promises';
import { expect, SELECT_TO_LINE_START, test, TO_END } from './helpers/test';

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
  await field.press(TO_END);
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
  await field.press(TO_END);
  await field.press(SELECT_TO_LINE_START);
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(field).toHaveValue(/\*\*Last line\*\*$/);
  await page.keyboard.press('ControlOrMeta+z');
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

const discard = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Discard unsaved changes?' });

test('Cancel asks when there are changes', async ({ page }) => {
  const field = await open(page);
  await field.pressSequentially('X');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await discard(page).getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue(/X/);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await discard(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(field).toHaveCount(0);
  // Without changes there is nothing to ask
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(field).toHaveCount(0);
});

for (const way of ['menu', 'search']) test(`asks before another project is opened from the ${way}`, async ({ page, dashboard }) => {
  await dashboard.write('other', 'specs/refunds/requirements.md', '# Refunds\n');
  const id = await dashboard.addProject('other');
  const field = await open(page);
  await field.pressSequentially('X');
  const change = async () => {
    if (way === 'search') {
      await page.keyboard.press('Control+k');
      await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
      await page.keyboard.type('switch project');
      await expect(page.getByRole('option').first()).toContainText('other');
      return page.keyboard.press('Enter');
    }
    await page.getByTestId('project-dropdown-toggle').click();
    await page.getByTestId(`project-dropdown-item-${id}`).click();
  };
  await change();
  await discard(page).getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue(/X/);
  await expect(page.getByTestId('project-dropdown-toggle')).toContainText('shop');
  await change();
  await discard(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByTestId('project-dropdown-toggle')).toContainText('other');
  await expect(page).toHaveURL('/specs');
});

for (const way of ['Escape', 'a click next to it'] as const) test(`people type on after they close the search with ${way}`, async ({ page }) => {
  const field = await open(page);
  await field.pressSequentially('one');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
  if (way === 'Escape') await page.keyboard.press(way);
  else await page.mouse.click(1300, 20);
  await expect(page.getByRole('combobox', { name: 'Search' })).toHaveCount(0);
  await expect(field).toBeFocused();
  await page.keyboard.type(' two');
  await expect(field).toHaveValue(/^one two# Notes/);
});

for (const [query, result] of [['overview', 'Overview'], ['switch project', 'other']] as const) test(`people type on after they keep the text and do not open ${result} from the search`, async ({ page, dashboard }) => {
  await dashboard.write('other', 'specs/refunds/requirements.md', '# Refunds\n');
  await dashboard.addProject('other');
  const field = await open(page);
  await field.pressSequentially('one');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
  await page.keyboard.type(query);
  await expect(page.getByRole('option').first()).toContainText(result);
  await page.keyboard.press('Enter');
  await discard(page).getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toBeFocused();
  await page.keyboard.type(' two');
  await expect(field).toHaveValue(/^one two# Notes/);
});

test('asks before the task list replaces the editor', async ({ page }) => {
  await page.goto('/specs/checkout-redesign/tasks');
  await page.getByText('Document', { exact: true }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  const field = page.getByRole('textbox', { name: 'Markdown of Tasks' });
  await field.pressSequentially('X');
  await page.getByText('Board', { exact: true }).click();
  await discard(page).getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue(/X/);
  await page.getByRole('group', { name: 'View' }).getByText('List').click();
  await discard(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('link', { name: 'Send the confirmation email' })).toBeVisible();
});

test.describe('when the spec is not there for a while', () => {
  test.use({ allowErrors: [/404|409|410|500/] });

  test('keeps the text while the spec is archived by somebody else', async ({ page, dashboard }) => {
    const field = await open(page);
    await field.pressSequentially('X');
    const [project] = (await (await fetch(`${dashboard.url}/api/projects/list`)).json()) as { projectId: string }[];
    const post = (action: string) => fetch(`${dashboard.url}/api/projects/${project!.projectId}/specs/saved-addresses/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    await post('archive');
    await expect(page.getByRole('alert').filter({ hasText: 'This spec was archived or removed' })).toBeVisible();
    await expect(field).toHaveValue(/X/);

    // Saving does not bring the spec back as a single file
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const message = page.getByRole('region', { name: 'Messages' });
    await expect(message).toContainText('The document was not saved');
    await expect(message).toContainText('Your text is still here');
    await expect(field).toHaveValue(/X/);
    expect(await dashboard.exists('shop', 'specs/saved-addresses')).toBe(false);

    await post('unarchive');
    await expect(page.getByRole('alert').filter({ hasText: 'This spec was archived or removed' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => dashboard.read('shop', file)).toContain('X');
  });

  test('keeps the text when a reload fails', async ({ page, dashboard }) => {
    const field = await open(page);
    await field.pressSequentially('X');
    await page.route('**/specs/saved-addresses/all', (route) => route.fulfill({ status: 500, json: { error: 'Disk is busy' } }));
    await dashboard.write('shop', 'specs/saved-addresses/design.md', '# Design\n');
    await expect(page.getByText('Disk is busy')).toBeVisible();
    await expect(field).toHaveValue(/X/);
  });
});

test('archiving from the menu asks first', async ({ page, dashboard }) => {
  const field = await open(page);
  await field.pressSequentially('X');
  await page.getByRole('button', { name: 'Actions for Saved addresses' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await discard(page).getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue(/X/);
  expect(await dashboard.exists('shop', file)).toBe(true);
});

test.describe('when the file changes on disk', () => {
  // A refused save is answered with 409, which the browser logs
  test.use({ allowErrors: [/409/] });

  test('never overwrites it silently', async ({ page, dashboard }) => {
    const field = await open(page);
    // Hold back the live update, so that only the server can notice
    await page.routeWebSocket(/./, () => undefined);
    await field.press(TO_END);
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

  test('notices two changes that carry the same time', async ({ page, dashboard }) => {
    const time = new Date('2026-01-01T00:00:00Z');
    const write = async (content: string) => {
      await dashboard.write('shop', file, content);
      await utimes(dashboard.path('shop', ...file.split('/')), time, time);
    };
    await write('# First version\n');
    const field = await open(page);
    await expect(field).toHaveValue('# First version\n');
    await field.press(TO_END);
    await field.pressSequentially('mine');
    await write('# Second version\n');
    await page.keyboard.press('Control+s');
    await expect(page.getByRole('dialog', { name: 'The file changed on disk' })).toContainText('Second version');
    expect(await dashboard.read('shop', file)).toBe('# Second version\n');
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
