import type { Page } from '@playwright/test';
import { expect, test, TO_END } from './helpers/test';

const pages = ['/', '/projects', '/reviews', '/reviews/approval_1700000001000_ordertrackingrequirements', '/specs', '/specs/checkout-redesign/overview', '/specs/checkout-redesign/design', '/specs/checkout-redesign/tasks', '/tasks', '/logs', '/activity', '/steering', '/automation', '/settings/general', '/settings/notifications', '/settings/appearance', '/settings/about'];

/** Presses Tab from the top to the end of the page. Returns what got the focus, and what shows no sign of it. */
async function tabThrough(page: Page): Promise<{ reached: number; missed: string[]; invisible: string[] }> {
  await page.evaluate(() => {
    const seen = new Set<Element>();
    Object.assign(window, { seen });
    (document.activeElement as HTMLElement | null)?.blur();
  });
  const invisible: string[] = [];
  for (let step = 0; step < 250; step++) {
    await page.keyboard.press('Tab');
    const result = await page.evaluate(() => {
      const { seen } = window as unknown as { seen: Set<Element> };
      const element = document.activeElement;
      if (!element || element === document.body || seen.has(element)) return 'end';
      seen.add(element);
      const name = `${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent?.slice(0, 40)}`;
      // The label of a radio button or a field may carry the ring for it
      const shown = [element, element.parentElement!, element.closest('label') ?? element].some((e) => {
        const style = getComputedStyle(e);
        return (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow.includes('px 2px');
      });
      return shown ? '' : name;
    });
    if (result === 'end') break;
    if (result) invisible.push(result);
  }
  const { reached, missed } = await page.evaluate(() => {
    const { seen } = window as unknown as { seen: Set<Element> };
    const missed = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex="0"]')].filter((e) => {
      if (seen.has(e) || (e as HTMLButtonElement).disabled || !e.checkVisibility({ visibilityProperty: true }) || e.getClientRects().length === 0) return false;
      // Arrow keys move inside tabs and radio groups, so these are one stop
      if (e.getAttribute('role') === 'tab' || (e as HTMLInputElement).type === 'radio') return false;
      return true;
    });
    return { reached: seen.size, missed: missed.map((e) => `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent?.slice(0, 40)}`) };
  });
  return { reached, missed, invisible };
}

for (const path of pages) {
  test(`Tab reaches every control and shows where it is: ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    // Approve waits until the document was on screen for a moment, and Tab skips it until then
    if (path.startsWith('/reviews/')) await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
    const { reached, missed, invisible } = await tabThrough(page);
    expect(missed).toEqual([]);
    expect(invisible).toEqual([]);
    expect(reached).toBeGreaterThan(10);
  });
}

test('works without a mouse: change a task, edit a document, add and delete a job', async ({ page, dashboard }) => {
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  // The first Tab skips the menu
  await page.goto('/tasks');
  await expect(page.getByRole('link', { name: 'Send the confirmation email' })).toBeVisible();
  await press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await press('Enter', 'Tab');
  await expect(page.getByRole('searchbox', { name: 'Search tasks' })).toBeFocused();

  await page.getByRole('link', { name: 'Send the confirmation email' }).focus();
  await press('Enter');
  const panel = page.getByRole('complementary', { name: 'Task 3' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Status of task 3: To do' }).focus();
  await press('Enter');
  // Keys only count once the menu has taken the focus, a moment after it is visible
  await expect(page.getByRole('menuitemradio', { name: 'To do' })).toBeFocused();
  await page.keyboard.type('Done');
  await expect(page.getByRole('menuitemradio', { name: 'Done' })).toBeFocused();
  await press('Enter');
  await expect.poll(() => dashboard.read('shop', 'specs/checkout-redesign/tasks.md')).toMatch(/- \[x\] 3\. /);

  await page.goto('/steering');
  await page.getByRole('button', { name: 'Edit' }).focus();
  await press('Enter');
  const editor = page.getByRole('textbox', { name: 'Markdown of Product' });
  await expect(editor).toBeFocused();
  await press(TO_END);
  await page.keyboard.type('\n\nWritten without a mouse.');
  await press('Control+s');
  await expect.poll(() => dashboard.read('shop', 'steering/product.md')).toMatch(/\n\nWritten without a mouse\.$/);

  await page.goto('/automation');
  await page.getByRole('button', { name: 'New job' }).focus();
  await press('Enter');
  const form = page.getByRole('dialog', { name: 'New job' });
  await expect(form).toBeVisible();
  await form.getByRole('textbox', { name: 'Name' }).focus();
  await press('Control+a');
  await page.keyboard.type('Tidy up');
  await press('Enter');
  await expect(form).toBeHidden();
  await page.getByRole('button', { name: 'Actions for Tidy up' }).focus();
  await press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Run now' })).toBeFocused();
  await press('End', 'Enter');
  await expect(page.getByRole('dialog', { name: 'Delete Tidy up?' })).toBeVisible();
  await press('Escape');
  await expect(page.getByRole('dialog', { name: 'Delete Tidy up?' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Tidy up' })).toBeVisible();
});
