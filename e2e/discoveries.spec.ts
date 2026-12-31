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

  await first.getByRole('button', { name: 'Plan should change' }).click();
  await expect(first.getByRole('button')).toHaveText(['Change']);
  await expect(first.getByRole('button', { name: 'Change' })).toBeFocused();
  await expect(first).toContainText('Plan should change');
  await expect(menu).toHaveAccessibleName('Implementation logs 1 new discovery');
  expect(await dashboard.read('shop', file)).toContain('- **Decision:** plan-change');

  await second.getByRole('button', { name: 'Not right' }).click();
  await expect(menu).toHaveAccessibleName('Implementation logs');
  await expect(row).toContainText('2 discoveries');

  // A wrong click can be corrected
  await second.getByRole('button', { name: 'Change' }).click();
  await expect(second.getByRole('button', { pressed: true })).toHaveText('Not right');
  const before = await dashboard.read('shop', file);
  await second.getByRole('button', { name: 'Cancel' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change']);
  await second.getByRole('button', { name: 'Change' }).click();
  await second.getByRole('button', { name: 'Not right' }).click();
  await expect(second.getByRole('button', { name: 'Change' })).toBeFocused();
  expect(await dashboard.read('shop', file)).toBe(before);
  await second.getByRole('button', { name: 'Change' }).click();
  await second.getByRole('button', { name: 'Only a detail' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change']);
  const saved = await dashboard.read('shop', file);
  expect(saved.match(/Decision:\*\* .*/g)).toEqual(['Decision:** plan-change', 'Decision:** detail']);
  expect(await dashboard.read('shop', 'specs/checkout-redesign/requirements.md')).toBe(requirements);

  await page.reload();
  await expect(first).toContainText('Plan should change');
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
  test('is shown with its new text, and nothing is saved', async ({ page, dashboard }) => {
    const decided = LOG.replace('Reuse it', '$&\n- **Decision:** detail\n- **Decided:** 2026-01-06T11:00:00.000Z');
    const changed = decided.replace('Reuse it', 'Write a new one');
    await dashboard.write('shop', file, decided);
    await page.goto('/logs?log=22222222-0000-4000-8000-000000000000');
    const second = page.getByRole('complementary', { name: 'Log of task 2' }).getByRole('listitem').filter({ hasText: 'The form exists' });
    await second.getByRole('button', { name: 'Change' }).click();
    // An agent is a moment faster than the click
    await page.route('**/discoveries/2', async (route) => {
      await dashboard.write('shop', file, changed);
      await route.continue();
    }, { times: 1 });
    await second.getByRole('button', { name: 'Not right' }).click();
    await expect(page.getByText('The text has changed. Read the new version, then choose again.')).toBeVisible();
    await expect(second).toContainText('Write a new one');
    expect(await dashboard.read('shop', file)).toBe(changed);

    await second.getByRole('button', { name: 'Not right' }).click();
    await expect(second.getByRole('button')).toHaveText(['Change']);
    expect(await dashboard.read('shop', file)).toContain('- **Proposal:** Write a new one\n- **Decision:** not-right\n');
  });
});
