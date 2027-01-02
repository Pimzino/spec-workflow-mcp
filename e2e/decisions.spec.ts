import { chmod } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { commentOn, expect, test } from './helpers/test';

const statuses = (dashboard: Dashboard) => Promise.all(['steering', 'gift-cards', 'order-tracking'].map(async (spec) => (await dashboard.approval('shop', spec)).status));
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const openOldest = async (page: Page) => {
  await page.goto('/reviews');
  await page.getByRole('link', { name: 'Open oldest review' }).click();
  await expect(page.locator('.doc h1')).toHaveText('Product');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
};

// A decision only ever applies to a document that has been on screen
for (const pause of [0, 80, 150, 300, 450]) {
  test(`two clicks ${pause} ms apart approve one document`, async ({ page, dashboard }) => {
    await openOldest(page);
    const box = (await page.getByRole('button', { name: 'Approve' }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(pause);
    await page.mouse.down();
    await page.mouse.up();
    await expect(title(page, 'Gift cards design')).toBeVisible();
    await page.waitForTimeout(700);
    expect(await statuses(dashboard)).toEqual(['approved', 'pending', 'pending']);
  });
}

test('holding the key down approves one document', async ({ page, dashboard }) => {
  await openOldest(page);
  for (let i = 0; i < 60; i++) {
    await page.keyboard.down('a');
    await page.waitForTimeout(30);
  }
  await page.keyboard.up('a');
  expect(await statuses(dashboard)).toEqual(['approved', 'pending', 'pending']);
});

test('waits for the next document when the network is slow', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'gift-cards');
  await page.route(`**/approvals/${id}/content`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await openOldest(page);
  await page.keyboard.press('a');
  await expect(title(page, 'Gift cards design')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByRole('button', { name: 'Approve' })).toBeDisabled();
  await page.keyboard.press('a');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
  expect(await statuses(dashboard)).toEqual(['approved', 'pending', 'pending']);
});

test('does not approve a text that changed without being shown', async ({ page, dashboard }) => {
  // The live update never arrives
  await page.routeWebSocket(/./, () => undefined);
  await openOldest(page);
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('The document has changed')).toBeVisible();
  await expect(page.getByText('Acme sells cars now.')).toBeVisible();
  expect((await dashboard.approval('shop', 'steering')).status).toBe('pending');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'steering')).status).toBe('approved');
});

test.describe('the file changes on the way to the server', () => {
  // The browser logs the refusal
  test.use({ allowErrors: [/409/] });
  test('does not approve a text that changes after the last look at the file', async ({ page, dashboard }) => {
    await page.routeWebSocket(/./, () => undefined);
    await openOldest(page);
    await page.route('**/approvals/*/approve', async (route) => {
      await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
      await route.continue();
    }, { times: 1 });
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('The document has changed')).toBeVisible();
    await expect(page.getByText('Acme sells cars now.')).toBeVisible();
    await expect(title(page, 'Product steering document')).toBeVisible();
    expect((await dashboard.approval('shop', 'steering')).status).toBe('pending');
    await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect.poll(async () => (await dashboard.approval('shop', 'steering')).status).toBe('approved');
  });
});

test('a list decision leaves out what changed since it was read', async ({ page, dashboard }) => {
  await page.routeWebSocket(/./, () => undefined);
  await openOldest(page);
  await page.waitForTimeout(1000);
  await page.getByRole('link', { name: 'Reviews', exact: true }).first().click();
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  const approveAll = async (count: number) => {
    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('dialog', { name: `Approve the selected documents (${count})?` }).getByRole('button', { name: 'Approve' }).click();
  };
  await approveAll(3);
  await expect(page.getByText('Documents approved: 2')).toBeVisible();
  await expect(page.getByText('The document has changed')).toBeVisible();
  expect(await statuses(dashboard)).toEqual(['pending', 'approved', 'approved']);
  await expect(page.getByRole('row')).toHaveCount(2); // The approved ones stay in the list until it has loaded again
  // The new text has not been read yet, so asking again does not help
  await approveAll(1);
  await expect(page.getByText('Documents approved: 0')).toBeVisible();
  expect((await dashboard.approval('shop', 'steering')).status).toBe('pending');

  await page.getByRole('link', { name: 'Open oldest review' }).click();
  await expect(page.getByText('Acme sells cars now.')).toBeVisible();
  await page.waitForTimeout(1000);
  await page.getByRole('link', { name: 'Reviews', exact: true }).first().click();
  await approveAll(1);
  await expect.poll(() => statuses(dashboard)).toEqual(['approved', 'approved', 'approved']);
});

const inList = async (page: Page, action: 'Approve' | 'Reject', reason?: string) => {
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: action }).click();
  const dialog = page.getByRole('dialog');
  if (reason) await dialog.getByRole('textbox', { name: 'Reason' }).fill(reason);
  await dialog.getByRole('button', { name: action }).click();
};

test('a list decision on a review that was never opened says what to do when its document changed', async ({ page, dashboard }) => {
  await page.routeWebSocket(/./, () => undefined);
  await page.goto('/reviews');
  await expect(page.getByRole('row')).toHaveCount(4);
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  await inList(page, 'Approve');
  await expect(page.getByText('changed since this list was loaded')).toBeVisible();
  expect(await statuses(dashboard)).toEqual(['pending', 'approved', 'approved']);
});

test('the list follows its documents', async ({ page, dashboard }) => {
  await page.goto('/reviews');
  await expect(page.getByRole('row')).toHaveCount(4);
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  await dashboard.write('shop', 'specs/gift-cards/design.md', '# Another design\n');
  await page.waitForTimeout(1500);
  await inList(page, 'Approve');
  await expect.poll(() => statuses(dashboard)).toEqual(['approved', 'approved', 'approved']);
});

test('a large document has to be opened before it is decided', async ({ page, dashboard }) => {
  await dashboard.write('shop', 'steering/product.md', `# Product\n\n${'Acme sells cars now. '.repeat(60)}\n\n`.repeat(2000));
  await page.goto('/reviews');
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
  const dialog = page.getByRole('dialog', { name: 'Approve the selected documents (2)?' });
  await expect(dialog.getByText('too large for the list')).toBeVisible();
  await expect(dialog).toContainText('Product steering document');
  await dialog.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Documents approved: 2')).toBeVisible();
  expect(await statuses(dashboard)).toEqual(['pending', 'approved', 'approved']);

  await expect(page.getByRole('row')).toHaveCount(2); // The approved ones stay in the list until it has loaded again
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Approve' })).toBeDisabled();
});

test.describe('a document that cannot be read', () => {
  // The browser logs the refusal
  test.use({ allowErrors: [/423|410|404/] });

  test('stops the decision and keeps what was typed', async ({ page, dashboard }) => {
    await openOldest(page);
    await commentOn(page, 'Acme sells', 'Since when?');
    await page.route('**/approvals/*/reject', (route) => route.fulfill({ status: 423, json: { error: 'x' } }), { times: 1 });
    await page.getByRole('button', { name: 'Reject' }).click();
    const reason = page.getByRole('textbox', { name: 'Reason' });
    await reason.fill('Too early');
    await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText('cannot be read right now')).toBeVisible();
    await expect(reason).toHaveValue('Too early');
    await expect(page.locator('article[id^="note-"]')).toHaveCount(1);
    expect(await statuses(dashboard)).toEqual(['pending', 'pending', 'pending']);
    await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
    await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'pending', 'pending']);
  });

  test('says when it is missing', async ({ page }) => {
    await openOldest(page);
    await page.route('**/approvals/*/approve', (route) => route.fulfill({ status: 410, json: { error: 'x' } }));
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('There is no document at this path')).toBeVisible();
  });

  /** A request that replaces the one for the steering document. */
  const requestAbout = async (dashboard: Dashboard, filePath: string) => {
    const { id } = await dashboard.approval('shop', 'steering');
    const file = `approvals/steering/${id}.json`;
    await dashboard.write('shop', file, JSON.stringify({ ...JSON.parse(await dashboard.read('shop', file)), filePath }));
    return id;
  };
  const rejectPage = async (page: Page) => {
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Reject' }).click();
    await page.getByRole('textbox', { name: 'Reason' }).fill('Not like this');
    await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  };

  for (const from of ['list', 'page']) {
    test(`a request about a folder can be rejected from the ${from}`, async ({ page, dashboard }) => {
      const id = await requestAbout(dashboard, '.spec-workflow/specs');
      if (from === 'list') {
        await page.goto('/reviews');
        await page.getByRole('checkbox', { name: 'Select all rows' }).check();
        await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
        await expect(page.getByRole('dialog').getByText('There is no document for these')).toBeVisible();
        await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
        await inList(page, 'Reject', 'Not like this');
        await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'rejected', 'rejected']);
      } else {
        await page.goto(`/reviews/${id}`);
        await expect(page.getByText('There is no document at this path')).toBeVisible();
        await rejectPage(page);
        await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'pending', 'pending']);
      }
    });

    test(`a review of an unreadable file can be rejected from the ${from}`, async ({ page, dashboard }) => {
      test.skip(process.platform === 'win32' || process.getuid?.() === 0, 'The file stays readable here');
      const { id } = await dashboard.approval('shop', 'steering');
      await chmod(dashboard.path('shop', 'steering/product.md'), 0);
      if (from === 'list') {
        await page.goto('/reviews');
        await page.getByRole('checkbox', { name: 'Select all rows' }).check();
        const bar = page.getByRole('group', { name: 'Selected rows' });
        await bar.getByRole('button', { name: 'Approve' }).click();
        const dialog = page.getByRole('dialog', { name: 'Approve the selected documents (2)?' });
        await expect(dialog.getByText('cannot be read')).toBeVisible();
        await expect(dialog.getByText('too large')).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await inList(page, 'Reject', 'Not like this');
        await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'rejected', 'rejected']);
      } else {
        await page.goto(`/reviews/${id}`);
        await expect(page.getByText('The document cannot be read right now')).toBeVisible();
        await rejectPage(page);
        await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'pending', 'pending']);
      }
    });
  }

  test('keeps the reason of a list decision', async ({ page }) => {
    await page.route('**/approvals/batch/reject', async (route) => {
      const { ids } = route.request().postDataJSON() as { ids: string[] };
      await route.fulfill({ json: { success: false, total: ids.length, succeeded: [], failed: ids.map((id) => ({ id, error: 'x', reason: 'unreadable' })) } });
    });
    await page.goto('/reviews');
    await inList(page, 'Reject', 'Wrong direction');
    await expect(page.getByText('cannot be read right now')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByRole('textbox', { name: 'Reason' })).toHaveValue('Wrong direction');
  });
});

test('a review of a steering document follows its file', async ({ page, dashboard }) => {
  await openOldest(page);
  await dashboard.write('shop', 'steering/product.md', '# Product\n\nAcme sells cars now.\n');
  await expect(page.getByText('Acme sells cars now.')).toBeVisible();
});

test('a list decision names the documents, and one long key press does not confirm it', async ({ page, dashboard }) => {
  await page.goto('/reviews');
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(30);
  }
  await page.keyboard.up('Enter');
  const dialog = page.getByRole('dialog', { name: 'Approve the selected documents (3)?' });
  await expect(dialog).toContainText('Gift cards design');
  await expect(dialog).toContainText('Product steering document');
  expect(await statuses(dashboard)).toEqual(['pending', 'pending', 'pending']);
});

test('the second half of a double click does not confirm a dialog', async ({ page, dashboard }) => {
  await openOldest(page);
  await page.keyboard.press('x');
  await page.getByRole('textbox', { name: 'Reason' }).fill('Too early');
  const reject = page.getByRole('dialog').getByRole('button', { name: 'Reject' });
  await expect(reject).toBeEnabled();
  await reject.dispatchEvent('click', { detail: 2 });
  await page.waitForTimeout(500);
  expect(await statuses(dashboard)).toEqual(['pending', 'pending', 'pending']);
  await reject.click();
  await expect.poll(() => statuses(dashboard)).toEqual(['rejected', 'pending', 'pending']);
});

test('approving a list warns about unsent comments and undo brings them back', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await page.goto(`/reviews/${id}`);
  await commentOn(page, 'within 500 ms', 'On which device?');
  await page.goto('/reviews');
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Unsent comments: 1');
  await dialog.getByRole('button', { name: 'Approve and discard' }).click();
  await expect(page.getByText('Documents approved: 3')).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('row')).toHaveCount(4);
  // The rows can be back before the answer to the undo, and only that brings back the comments
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('swm:comments:')))).toBe(true);
  await page.goto(`/reviews/${id}`);
  await expect(page.locator('article[id^="note-"]')).toContainText('On which device?');
});
