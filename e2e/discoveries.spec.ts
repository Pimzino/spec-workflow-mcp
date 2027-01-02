import type { Dashboard } from './helpers/dashboard';
import { expect, test } from './helpers/test';

const file = 'specs/checkout-redesign/Implementation Logs/task-2_20260106T1000_22222222.md';
const LOG = `# Implementation Log: Task 2

**Summary:** Built the payment form

**Timestamp:** 2026-01-06T10:00:00.000Z
**Log ID:** 22222222-0000-4000-8000-000000000000

---

## Statistics

- **Lines Added:** +80
- **Lines Removed:** -3
- **Files Changed:** 1
- **Net Change:** 77

## Discoveries

#### 1. Cards need 3 seconds, not 500 ms
- **Affects:** Requirements, 1
- **Evidence:** <img src=x onerror="document.title='run'"> measured in form.test.ts
- **Proposal:** Allow 3 seconds for the bank

#### 2. The form exists already
- **Affects:** Design
- **Evidence:** src/shared/form.ts
- **Proposal:** Reuse it

## Files Modified
- src/form.ts
`;
const seed = (dashboard: Dashboard) => dashboard.write('shop', file, LOG);

test('the keyboard goes on after a decision, also when the live update comes before the answer', async ({ page, dashboard }) => {
  await seed(dashboard);
  const held = () => {
    let resolve = () => {};
    const promise = new Promise<void>((done) => (resolve = done));
    return { promise, resolve };
  };
  const answers = [held(), held()];
  let requests = 0;
  await page.route('**/discoveries/*', async (route) => {
    const { promise } = answers[requests++]!;
    const response = await route.fetch();
    await promise;
    await route.fulfill({ response });
  });
  await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
  const items = page.getByRole('complementary', { name: 'Log of task 2' }).getByRole('listitem');
  const [first, second] = [items.filter({ hasText: 'Cards need' }), items.filter({ hasText: 'The form exists' })];
  await first.getByRole('button', { name: 'Plan should change' }).press('Enter');
  const change = first.getByRole('button', { name: 'Change choice' });
  await expect(change).toBeVisible();
  answers[0]!.resolve();
  await expect(change).toBeFocused();

  // Somebody who does something else meanwhile is not disturbed
  await second.getByRole('button', { name: 'Not right' }).press('Enter');
  await expect(second.getByRole('button', { name: 'Change choice' })).toBeVisible();
  const search = page.getByRole('searchbox');
  await search.focus();
  answers[1]!.resolve();
  await expect(second.getByRole('button', { name: 'Change choice' })).toBeEnabled();
  await expect(search).toBeFocused();
});

test('the keyboard goes on after a decision, also when the page is busy', async ({ page, dashboard }, testInfo) => {
  await seed(dashboard);
  // The page uses the answer as soon as it shows the live update, and before React runs its effects, which it does in a message to itself
  await page.addInitScript(() => {
    const { postMessage } = MessagePort.prototype;
    MessagePort.prototype.postMessage = function (...args: unknown[]) {
      setTimeout(() => Reflect.apply(postMessage, this, args), 50);
    };
    const { fetch } = window;
    window.fetch = async (...args) => {
      const answer = await fetch(...args);
      if (answer.url.includes('/discoveries/')) await new Promise((resolve) => new MutationObserver(resolve).observe(document.querySelector('[role=group]')!.parentElement!, { childList: true }));
      return answer;
    };
  });
  const answer = page.waitForResponse('**/discoveries/*');
  let decided = false;
  await page.routeWebSocket(/\/ws\?/, (socket) => {
    socket.connectToServer().onMessage(async (message) => {
      if (decided) await answer;
      socket.send(message);
    });
  });
  await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
  const first = page.getByRole('complementary', { name: 'Log of task 2' }).getByRole('listitem').filter({ hasText: 'Cards need' });
  const button = first.getByRole('button', { name: 'Plan should change' });
  await expect(button).toBeVisible();
  decided = true;
  await button.press('Enter');
  await expect(first.getByRole('button', { name: 'Change choice' })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('focus.png') });
});

test('shows discoveries and saves what a person decides', async ({ page, dashboard }) => {
  await seed(dashboard);
  const requirements = await dashboard.read('shop', 'specs/checkout-redesign/requirements.md');
  await page.goto('/logs');
  const menu = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Implementation logs/ });
  await expect(menu).toHaveAccessibleName('Implementation logs 2 new discoveries');
  const row = page.getByRole('row', { name: /Built the payment form/ });
  await expect(row).toContainText('2 new discoveries');

  await page.getByRole('link', { name: 'Built the payment form' }).click();
  const panel = page.getByRole('complementary', { name: 'Log of task 2' });
  const [first, second] = [panel.getByRole('listitem').filter({ hasText: 'Cards need' }), panel.getByRole('listitem').filter({ hasText: 'The form exists' })];
  // Text from an agent stays text
  await expect(first).toContainText('<img src=x onerror=');
  await expect(first.locator('img')).toHaveCount(0);
  await expect(first).toContainText('Allow 3 seconds for the bank');
  // The section sits before the files, and nothing of it is taken for a file
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Discoveries (2)', 'Files changed (1)']);

  // Safari does not focus a button that is clicked
  await first.getByRole('button', { name: 'Plan should change' }).press('Enter');
  await expect(first.getByRole('button')).toHaveText(['Change choice']);
  await expect(first.getByRole('button', { name: 'Change choice' })).toBeFocused();
  await expect(first).toContainText('Plan should change');
  await expect(menu).toHaveAccessibleName('Implementation logs 1 new discovery');
  expect(await dashboard.read('shop', file)).toContain('- **Decision:** plan-change');
  // Both marks: one does not hide the other
  await expect(row).toContainText('1 new discovery');
  await expect(row).toContainText('Plan should change');
  // Next to the open log there is less room, and the title stays readable
  expect(await page.getByRole('link', { name: 'Built the payment form' }).evaluate((link) => link.scrollWidth <= link.clientWidth)).toBe(true);

  await second.getByRole('button', { name: 'Not right' }).click();
  await expect(menu).toHaveAccessibleName('Implementation logs');
  await expect(row).toContainText('Plan should change');
  await expect(row).not.toContainText('discover');

  // A wrong click can be corrected
  await second.getByRole('button', { name: 'Change choice' }).click();
  await expect(second.getByRole('button', { pressed: true })).toHaveText('Not right');
  const before = await dashboard.read('shop', file);
  await second.getByRole('button', { name: 'Cancel' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change choice']);
  await second.getByRole('button', { name: 'Change choice' }).click();
  await second.getByRole('button', { name: 'Not right' }).click();
  await expect(second.getByRole('button', { name: 'Change choice' })).toBeFocused();
  expect(await dashboard.read('shop', file)).toBe(before);
  await second.getByRole('button', { name: 'Change choice' }).click();
  await second.getByRole('button', { name: 'Only a detail' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change choice']);
  const saved = await dashboard.read('shop', file);
  expect(saved.match(/Decision:\*\* .*/g)).toEqual(['Decision:** plan-change', 'Decision:** detail']);
  expect(await dashboard.read('shop', 'specs/checkout-redesign/requirements.md')).toBe(requirements);

  await page.reload();
  await expect(first).toContainText('Plan should change');
  await first.getByRole('button', { name: 'Change choice' }).click();
  await first.getByRole('button', { name: 'Only a detail' }).click();
  await expect(row).toContainText('2 discoveries');
  await expect(row).not.toContainText('Plan should change');
});

const MEANING = {
  'Plan should change': 'True, but the requirements or the design still need an update.',
  'Only a detail': 'True, but the plan can stay as it is.',
  'Not right': 'The evidence does not support this discovery.',
};

test('explains the choices to a mouse, the keyboard and a screen reader', async ({ page, dashboard }) => {
  await seed(dashboard);
  await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
  const panel = page.getByRole('complementary', { name: 'Log of task 2' });
  const group = panel.getByRole('group').first();
  const shown = page.locator('.tooltip:popover-open');
  for (const [name, text] of Object.entries(MEANING)) {
    const button = group.getByRole('button', { name, exact: true });
    await expect(button).toHaveAccessibleDescription(text);
    await button.hover();
    await expect(shown).toHaveText(text);
    // It covers neither a choice nor the text above
    expect((await shown.boundingBox())!.y).toBeGreaterThan((await group.boundingBox())!.y + (await group.boundingBox())!.height);
  }
  await page.mouse.move(0, 0);
  await expect(shown).toHaveCount(0);

  await group.getByRole('button').first().focus();
  await page.keyboard.press('Shift+Tab');
  for (const text of Object.values(MEANING)) {
    await page.keyboard.press('Tab');
    await expect(shown).toHaveText(text);
  }
  await page.keyboard.press('Escape');
  await expect(shown).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('keeps an explanation with its choice when the window or the page moves', async ({ page, dashboard }) => {
  await seed(dashboard);
  await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
  const group = page.getByRole('complementary', { name: 'Log of task 2' }).getByRole('group').first();
  const shown = page.locator('.tooltip:popover-open');
  const [first, last] = [group.getByRole('button').first(), group.getByRole('button').last()];
  /** Size of the explanation, and where it is next to the choice. */
  const place = async (button: typeof first) => {
    await expect(shown).toBeVisible();
    const [tip, box] = [(await shown.boundingBox())!, (await button.boundingBox())!];
    return [tip.width, tip.height, tip.x - box.x, tip.y - box.y].map(Math.round);
  };
  // At the edge of the window, where its width decides the place
  await last.hover();
  const before = await place(last);
  await page.mouse.move(0, 0);
  await expect(shown).toHaveCount(0);
  await page.setViewportSize({ width: 1190, height: 500 });
  // Otherwise each browser scrolls as far as it likes
  await last.evaluate((button) => button.scrollIntoView({ block: 'center' }));
  await last.hover();
  expect(await place(last)).toEqual(before);
  await page.mouse.move(0, 0);
  await expect(shown).toHaveCount(0);

  await page.keyboard.press('Tab');
  await first.focus();
  await place(first);
  // Tab can scroll the choice into view first, and that must not close it
  await page.waitForTimeout(200);
  await expect(shown).toBeVisible();
  // Nor does something else that scrolls
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 20px; height: 20px; overflow: auto';
    box.append(document.createElement('div'));
    (box.firstChild as HTMLElement).style.height = '99px';
    document.body.append(box);
    return new Promise<void>((done) => {
      box.addEventListener('scroll', () => done(), { once: true });
      box.scrollTop = 50;
    });
  });
  await expect(shown).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(shown).toHaveCount(0);
  await expect(first).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('shows both marks, and a tap decides without an explanation in the way', async ({ page, dashboard, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only in Chromium can a test hold a finger on the page');
    await dashboard.write('shop', file, LOG.replace(/^(- \*\*Proposal:.* it)$/m, '$1\n- **Decision:** plan-change'));
    await page.goto('/logs');
    const row = page.getByRole('row', { name: /Built the payment form/ });
    for (const mark of ['1 new discovery', 'Plan should change']) await expect(row.getByText(mark)).toBeInViewport({ ratio: 1 });
    await page.getByRole('link', { name: 'Built the payment form' }).tap();
    const first = page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Cards need' });
    // A long press on a choice, longer than the wait before a mouse sees the explanation
    const { x, y } = (await first.getByRole('button', { name: 'Not right' }).boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 10, y: y + 10 }] });
    await page.waitForTimeout(900);
    await expect(page.locator('.tooltip:popover-open')).toHaveCount(0);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    // And a tap that takes as long to save
    await page.route('**/discoveries/1', async (route) => {
      await new Promise((done) => setTimeout(done, 700));
      await route.continue();
    });
    await first.getByRole('button', { name: 'Only a detail' }).tap();
    await page.waitForTimeout(600);
    await expect(page.locator('.tooltip:popover-open')).toHaveCount(0);
    await expect(first.getByRole('button')).toHaveText(['Change choice']);
  });
});

test('finds the logs with new discoveries', async ({ page, dashboard }) => {
  await page.goto('/logs?spec=checkout-redesign');
  await expect(page.getByRole('link', { name: 'Created the order tables' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Discoveries' })).toHaveCount(0);
  // An agent writes one while the page is open
  await seed(dashboard);
  await page.getByRole('button', { name: 'Discoveries' }).click();
  await page.getByRole('checkbox', { name: 'New' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Created the order tables' })).toHaveCount(0);
  await page.getByRole('searchbox').fill('reuse it');
  await expect(page.getByRole('link', { name: 'Built the payment form' })).toBeVisible();

  // Once decided, the plans that still have to change can be found
  await dashboard.write('shop', file, LOG.replace(/^(- \*\*Proposal:.*)$/m, '$1\n- **Decision:** plan-change').replace(/^(- \*\*Proposal:.* it)$/m, '$1\n- **Decision:** detail'));
  await expect(page.getByText('No results for these filters')).toBeVisible();
  await page.goto('/logs?discoveries=plan-change');
  await expect(page.getByRole('link', { name: 'Built the payment form' })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2);
});

test('starts each row at the right in Arabic', async ({ page, dashboard }) => {
  await seed(dashboard);
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'ar'));
  await page.goto('/logs');
  for (const name of ['Built the payment form', 'Created the order tables']) {
    const link = page.getByRole('link', { name });
    await expect(link).toBeVisible();
    const gap = await link.evaluate((element) => {
      const cell = element.closest('td')!;
      return cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingRight) - element.getBoundingClientRect().right;
    });
    expect(Math.abs(gap)).toBeLessThan(2);
  }
  await page.getByRole('link', { name: 'Built the payment form' }).click();
  const texts = page.getByRole('complementary').getByRole('listitem').filter({ hasText: 'Cards need' }).locator('bdi');
  await expect(texts).toHaveCount(4);
  for (const text of await texts.all()) {
    const gap = await text.evaluate((element) => element.parentElement!.getBoundingClientRect().right - Math.max(...[...element.getClientRects()].map((line) => line.right)));
    expect(Math.abs(gap)).toBeLessThan(2);
  }
});

test.describe('a decision that is refused', () => {
  test.use({ allowErrors: [/404/] });
  test('says so and asks again', async ({ page, dashboard }) => {
    await seed(dashboard);
    await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
    const panel = page.getByRole('complementary', { name: 'Log of task 2' });
    await page.route('**/discoveries/1', (route) => route.fulfill({ status: 404, json: { error: 'Discovery not found' } }));
    await panel.getByRole('button', { name: 'Only a detail' }).first().click();
    await expect(page.getByText('Your choice was not saved')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Only a detail' })).toHaveCount(2);
    expect(await dashboard.read('shop', file)).toBe(LOG);
  });
});

test.describe('a discovery that changed before the decision was saved', () => {
  test.use({ allowErrors: [/412/] });
  for (const [screen, width] of [['a desktop', 1440], ['a phone', 390]] as const) test(`is shown with its new text on ${screen}, and nothing is saved`, async ({ page, dashboard }) => {
    await page.setViewportSize({ width, height: 844 });
    const decided = LOG.replace('Reuse it', '$&\n- **Decision:** detail\n- **Decided:** 2026-01-06T11:00:00.000Z');
    const changed = decided.replace('Reuse it', 'Write a new one');
    await dashboard.write('shop', file, decided);
    await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
    const second = page.getByRole('listitem').filter({ hasText: 'The form exists' });
    await second.getByRole('button', { name: 'Change choice' }).click();
    // An agent is a moment faster than the click
    await page.route('**/discoveries/2', async (route) => {
      await dashboard.write('shop', file, changed);
      await route.continue();
    }, { times: 1 });
    await second.getByRole('button', { name: 'Not right' }).press('Enter');
    const message = second.getByRole('alert');
    await expect(message).toContainText('Your choice was not saved');
    await expect(message).toContainText('This discovery has changed. Read the new version, then choose again.');
    await expect(second.getByRole('button', { name: 'Not right' })).toBeFocused();
    await expect(second).toContainText('Write a new one');
    expect(await dashboard.read('shop', file)).toBe(changed);

    // Who leaves it and comes back starts anew
    await second.getByRole('button', { name: 'Cancel' }).click();
    await second.getByRole('button', { name: 'Change choice' }).click();
    await expect(message).toHaveCount(0);

    await second.getByRole('button', { name: 'Not right' }).click();
    await expect(second.getByRole('button')).toHaveText(['Change choice']);
    await expect(message).toHaveCount(0);
    expect(await dashboard.read('shop', file)).toContain('- **Proposal:** Write a new one\n- **Decision:** not-right\n');
  });

  test('is shown with the decision of somebody else, and the choice was not saved', async ({ page, dashboard }, testInfo) => {
    await seed(dashboard);
    await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
    const second = page.getByRole('listitem').filter({ hasText: 'The form exists' });
    const changed = LOG.replace('Reuse it', 'Write a new one\n- **Decision:** detail\n- **Decided:** 2026-01-06T11:00:00.000Z');
    await page.route('**/discoveries/2', async (route) => {
      await dashboard.write('shop', file, changed);
      await route.continue();
    });
    await second.getByRole('button', { name: 'Not right' }).press('Enter');
    await expect(second.getByRole('alert')).toContainText('Your choice was not saved');
    await expect(second.getByRole('button', { name: 'Change choice' })).toBeFocused();
    await expect(second).toContainText('Only a detail');
    await page.screenshot({ path: testInfo.outputPath('not-saved.png') });
    expect(await dashboard.read('shop', file)).toBe(changed);
  });
});
