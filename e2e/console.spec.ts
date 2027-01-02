import { expect, test } from './helpers/test';

test('search opens a task, a spec and a page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
  await page.keyboard.type('confirmation email');
  await expect(page.getByRole('option', { name: /Send the confirmation email/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Task 3' })).toBeVisible();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Search' })).toBeFocused();
  await page.keyboard.type('gift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/specs\/gift-cards/);
});

test('search changes the language, also from a language you cannot read', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  const options = page.getByRole('option');
  const search = async (text: string) => {
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('combobox')).toBeFocused();
    await page.keyboard.type(text);
  };
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  await search('');
  await expect(options.filter({ hasText: 'theme' })).toBeVisible();
  // There is only one project
  await expect(options.filter({ hasText: 'Switch project' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Language' })).toHaveCount(0);
  // The visible row leads to all of them, with the mouse and with the keyboard
  await options.filter({ hasText: 'Change language' }).click();
  await expect(page.getByRole('combobox')).toBeFocused();
  await expect(options).toHaveCount(11);
  await page.keyboard.type('germ');
  await expect(options).toHaveText(['DeutschGerman']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await search('change language');
  await expect(options).toHaveCount(11);
  await page.keyboard.press('Escape');

  await search('arabic');
  await expect(options).toHaveText(['العربيةArabic']);
  await page.keyboard.press('Enter');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await page.reload();
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await search('');
  await expect(options.filter({ hasText: 'تغيير اللغة' })).toHaveText('تغيير اللغةLanguage');
  while ((await options.filter({ hasText: 'تغيير اللغة' }).getAttribute('aria-selected')) !== 'true') await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(options).toHaveCount(11);
  await page.keyboard.press('Escape');
  // Words of other languages find them too
  await search('sprache');
  await expect(options).toHaveCount(11);
  await expect(options.filter({ hasText: 'الحالية' })).toHaveText('العربيةالحالية');
  await page.keyboard.press('ArrowUp');
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  await expect(options.last()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await search('german');
  await expect(options).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(html).toHaveAttribute('lang', 'de');
  await expect(html).toHaveAttribute('dir', 'ltr');
  await search('englisch');
  await options.filter({ hasText: 'English' }).click();
  await expect(html).toHaveAttribute('lang', 'en');
  await page.goto('/settings');
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
});

test('a saved language with an underscore works', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'de_DE'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('sprache');
  await expect(page.getByRole('option')).toHaveCount(11);
});

test('tables sort, filter, select with the keyboard and keep their state', async ({ page }) => {
  await page.goto('/specs');
  await page.getByRole('link', { name: 'Checkout redesign' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('x');
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Name' }).click();
  await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
  await page.getByRole('button', { name: 'Status' }).first().click();
  await page.getByRole('checkbox', { name: 'Pending review' }).check();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/specs?sort=name&status=in-review');
  await expect(page.getByRole('row')).toHaveCount(3);
  await page.getByRole('link', { name: 'Gift cards' }).click();
  await page.goBack();
  await expect(page.getByRole('row')).toHaveCount(3);
  await page.goto('/specs');
  await page.getByRole('button', { name: 'Remove filter Pending review' }).click();
  await expect(page.getByText('4 total')).toBeVisible();
});

test('the numbers on the overview open the list behind them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Pending reviews 3/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Tasks done 1 of 4/ })).toBeVisible();
  await page.getByRole('link', { name: /Specs in progress 1/ }).click();
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Checkout redesign' })).toBeVisible();
});

test('archives a spec, says so and undoes it', async ({ page, dashboard }) => {
  await page.goto('/specs');
  await page.getByRole('button', { name: 'Actions for Saved addresses' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByText('Archived: Saved addresses')).toBeVisible();
  expect(await dashboard.exists('shop', 'archive/specs/saved-addresses/requirements.md')).toBe(true);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'Saved addresses' })).toBeVisible();
  expect(await dashboard.exists('shop', 'specs/saved-addresses/requirements.md')).toBe(true);
});

test('names the new name when the archive already had one', async ({ page, dashboard }) => {
  await dashboard.write('shop', 'archive/specs/saved-addresses/requirements.md', '# Older\n');
  await page.goto('/specs');
  await page.getByRole('button', { name: 'Actions for Saved addresses' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByText(/The name was taken in the archive\. New name: saved-addresses/)).toBeVisible();
});

test.describe(() => {
  test.use({ allowErrors: [/400|409|500/] });
  test('shows why archiving was refused', async ({ page }) => {
    await page.route('**/archive', (route) => route.fulfill({ status: 400, json: { error: 'The folder is in use' } }));
    await page.goto('/specs');
    await page.getByRole('button', { name: 'Actions for Saved addresses' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(page.getByText('Not archived: Saved addresses')).toBeVisible();
    await expect(page.getByText('The folder is in use')).toBeVisible();
  });
});

test('old addresses and a refresh lead to the right page', async ({ page }) => {
  await page.goto('/#/approvals');
  await expect(page.getByRole('heading', { name: 'Reviews', level: 1 })).toBeVisible();
  await page.goto('/?x#/specs/view?name=gift-cards&doc=design');
  await expect(page).toHaveURL('/specs/gift-cards/design');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Gift cards', level: 1 })).toBeVisible();
});

test('a new review is announced once and kept in the inbox', async ({ page, dashboard }) => {
  await page.goto('/specs');
  await expect(page.getByRole('row')).toHaveCount(5);
  const message = page.getByRole('region', { name: 'Messages' }).getByText('Review requested: Addresses');
  await expect(page.getByRole('region', { name: 'Messages' }).locator('p')).toHaveCount(0);
  await dashboard.requestApproval('shop', { spec: 'saved-addresses', doc: 'requirements', title: 'Addresses', hoursAgo: 0 });
  await expect(message).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('row')).toHaveCount(5);
  await expect(message).toHaveCount(0);
  await page.getByRole('button', { name: /otifications/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Review requested: Addresses')).toBeVisible();
});

test('projects: no agent, a missing folder, and removal from the list', async ({ page, dashboard }) => {
  await dashboard.write('gone', 'specs/a/requirements.md', '# A\n');
  await dashboard.addProject('gone');
  const { rename } = await import('node:fs/promises');
  await rename(`${dashboard.root}/gone`, `${dashboard.root}/moved`);
  await page.goto('/projects');
  await expect(page.getByRole('row', { name: /^shop/ })).toContainText('No agent connected');
  const gone = page.getByRole('row', { name: /^gone/ });
  await expect(gone).toContainText('Folder not found', { timeout: 20_000 });
  await gone.getByRole('button', { name: 'gone', exact: true }).click();
  await expect(page.getByText('Reviews and specs of this project are not available.')).toBeVisible();
  await page.goto('/projects');
  await gone.getByRole('button', { name: 'Actions for gone' }).click();
  await page.getByRole('menuitem', { name: 'Remove from list' }).click();
  await expect(page.getByRole('dialog')).toContainText('No files are deleted');
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from list' }).click();
  await expect(gone).toHaveCount(0);
  await expect(page.getByTestId('project-dropdown-toggle')).toContainText('shop');
});

test.describe('trouble with the server', () => {
  test.use({ allowErrors: [/ERR_CONNECTION_REFUSED|429|WebSocket|ERR_EMPTY|ERR_CONNECTION_RESET|establish a connection to the server at ws:|Could not connect|connection was lost|Connection refused/] });

  test('says when the connection is lost and comes back', async ({ page, dashboard }) => {
    await page.goto('/');
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await dashboard.stop();
    await expect(page.getByText('Not connected', { exact: true })).toBeVisible();
    await dashboard.start();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 20_000 });
  });

  const pages = [
    { name: 'tasks', path: '/tasks', request: '**/api/projects/*/tasks', content: 'Send the confirmation email' },
    { name: 'logs', path: '/logs?log=11111111-0000-4000-8000-000000000000', request: '**/implementation-log', content: 'src/schema.ts' },
    { name: 'logs of one spec', path: '/logs?spec=checkout-redesign&log=11111111-0000-4000-8000-000000000000', request: '**/implementation-log', content: 'src/schema.ts' },
  ];
  for (const { name, path, request, content } of pages) {
    test(`waits when there were too many requests, and says so: ${name}`, async ({ page, dashboard }) => {
      const calls: number[] = [];
      await page.route(request, (route) =>
        calls.push(Date.now()) > 1 ? route.continue() : route.fulfill({ status: 429, headers: { 'retry-after': '5' }, json: { error: 'Too Many Requests' } }),
      );
      let states = 0;
      page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => (states += Number(String(payload).startsWith('{"type":"initial"')))));
      await page.goto(path);
      await expect(page.getByText('Too many requests. Trying again in 5 s.')).toBeVisible();
      // A new project makes the dashboard send the whole state to all pages. That is no reason to ask earlier
      const before = states;
      await dashboard.write('other', 'specs/a/requirements.md', '# A\n');
      await dashboard.addProject('other');
      await expect.poll(() => states, { timeout: 4000 }).toBeGreaterThan(before);
      await expect(page.getByText(content).first()).toBeVisible();
      expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(5000);
    });
  }

  for (const [{ path, request, name }, file, before, after] of [
    [pages[0]!, 'specs/checkout-redesign/tasks.md', 'Send the confirmation email', 'Send the receipt'],
    [pages[1]!, 'specs/checkout-redesign/Implementation Logs/task-1_20260105T1000_11111111.md', 'src/schema.ts', 'src/tables.ts'],
  ] as const) {
    for (const isLost of [true, false]) test(`shows a change that happened while the answer was on its way, ${isLost ? 'without' : 'with'} its live update: ${name}`, async ({ page, dashboard }) => {
      let states = 0;
      let updates = 0;
      // When the live update is lost, only the whole state arrives
      await page.routeWebSocket('**/ws?*', (socket) => {
        socket.connectToServer().onMessage((message) => {
          const isUpdate = /^{"type":"(task-status|implementation-log)-update"/.test(String(message));
          if (isUpdate && isLost) return;
          socket.send(message);
          states += Number(String(message).startsWith('{"type":"initial"'));
          updates += Number(isUpdate);
        });
      });
      let release = () => {};
      const released = new Promise<void>((resolve) => (release = resolve));
      let [hold, isHeld] = [isLost, false];
      await page.route(request, async (route) => {
        const response = await route.fetch();
        if (hold && !isHeld) {
          isHeld = true;
          await released;
        }
        await route.fulfill({ response });
      });
      const sendState = async () => {
        const seen = states;
        await dashboard.write('other', 'specs/a/requirements.md', '# A\n');
        await dashboard.addProject('other');
        await expect.poll(() => states).toBeGreaterThan(seen);
      };
      await page.goto(path);
      if (!isLost) {
        // The page is complete, and loads again with the next state
        await expect(page.getByText(before).first()).toBeVisible();
        await page.waitForTimeout(3000);
        hold = true;
        await sendState();
      }
      await expect.poll(() => isHeld).toBe(true);
      await dashboard.write('shop', file, (await dashboard.read('shop', file)).replace(before, after));
      if (isLost) await sendState();
      else await expect.poll(() => updates).toBeGreaterThan(0);
      release();
      await page.waitForTimeout(500);
      await expect(page.getByText(after).first()).toBeVisible();
    });
  }
});

test('settings: theme, language and the changelog', async ({ page }) => {
  await page.goto('/settings/appearance');
  await page.getByText('Dark', { exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('link', { name: 'About' }).click();
  await expect(page.getByRole('link', { name: 'npm' })).toHaveAttribute('href', /npmjs\.com/);
  await expect(page.getByRole('heading', { name: 'Changelog' })).toBeVisible();
  await expect(page.locator('.doc h2').first()).toContainText(/\d+\.\d+\.\d+/);
  await page.getByRole('link', { name: 'General' }).click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveClass(/dark/);
});
