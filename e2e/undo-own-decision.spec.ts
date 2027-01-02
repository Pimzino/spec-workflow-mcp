import { chmod, readdir, readFile, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { call, connect, createFirstAdmin, inDatabase, type Member, PASSWORD, test as withLogin } from './helpers/login';
import { commentOn, expect, test } from './helpers/test';

const SINCE = 'There is a newer decision. It stays.';
const LOCKED = 'The history cannot be written right now. Try again in a moment.';
const messages = (page: Page) => page.getByRole('region', { name: 'Messages' });
const note = (page: Page) => page.locator('article[id^="note-"]');
const undo = (page: Page) => messages(page).getByRole('button', { name: 'Undo' }).click();
const fileOf = async (dashboard: Dashboard, spec: string) => dashboard.path('shop', 'approvals', spec, `${(await dashboard.approval('shop', spec)).id}.json`);
const textOf = async (dashboard: Dashboard, spec: string) => readFile(await fileOf(dashboard, spec), 'utf8');

/** Somebody else with the same project. The body of the undo suits older versions too, so the test runs against them. */
async function somebodyElse(dashboard: Dashboard, headers: Record<string, string> = {}) {
  const base = `/api/projects/${await dashboard.addProject('shop', headers)}/approvals`;
  const send = async (path: string, body: object) => {
    const { status, body: text } = await call(dashboard.url, 'POST', `${base}/${path}`, headers, body);
    expect(status, text).toBe(200);
    return JSON.parse(text) as { failed: unknown[] };
  };
  return {
    undo: async (spec: string) => {
      const { id, respondedAt } = JSON.parse(await textOf(dashboard, spec)) as { id: string; respondedAt: string };
      expect((await send('batch/undo', { ids: [id], decisions: { [id]: respondedAt } })).failed).toEqual([]);
    },
    reject: async (spec: string) => send(`${(await dashboard.approval('shop', spec)).id}/reject`, { response: 'Too early' }),
  };
}

async function approve(page: Page, id: string, unsent?: string) {
  await page.goto(`/reviews/${id}`);
  if (unsent) await commentOn(page, 'within 500 ms', unsent);
  await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Approve' }).click();
  if (unsent) await page.getByRole('dialog').getByRole('button', { name: 'Approve and discard' }).click();
  await expect(messages(page)).toContainText('Approved');
}

async function approveAll(page: Page) {
  await page.getByRole('link', { name: 'Reviews', exact: true }).first().click();
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Approve/ }).click();
}

test('an old undo leaves the decision of somebody else alone and says why', async ({ page, dashboard }, testInfo) => {
  await approve(page, (await dashboard.approval('shop', 'order-tracking')).id);
  const other = await somebodyElse(dashboard);
  await other.undo('order-tracking');
  await other.reject('order-tracking');
  const before = await textOf(dashboard, 'order-tracking');

  await undo(page);
  await expect(messages(page)).toContainText('Undo did not work');
  await expect(messages(page)).toContainText(SINCE);
  await page.screenshot({ path: testInfo.outputPath('since.png'), animations: 'disabled' });
  expect(await textOf(dashboard, 'order-tracking')).toBe(before);
});

for (const { what, why, happen } of [
  {
    what: 'somebody else has decided since',
    why: SINCE,
    happen: async (dashboard: Dashboard) => {
      const other = await somebodyElse(dashboard);
      await other.undo('gift-cards');
      await other.reject('gift-cards');
    },
  },
  {
    what: 'the agent has deleted one',
    why: 'This review does not exist',
    happen: async (dashboard: Dashboard) => {
      const agent = await connect(dashboard.url);
      const { id } = await dashboard.approval('shop', 'gift-cards');
      expect(await agent.callTool({ name: 'approvals', arguments: { projectPath: join(dashboard.root, 'shop'), action: 'delete', approvalId: id } })).not.toMatchObject({ isError: true });
      await agent.close();
    },
  },
]) test(`an undo of a list brings back the comments of each review that it takes back: ${what}`, async ({ page, dashboard }, testInfo) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await page.goto(`/reviews/${id}`);
  await commentOn(page, 'within 500 ms', 'On which device?');
  await approveAll(page);
  await expect(messages(page)).toContainText('Documents approved: 3');
  await happen(dashboard);
  const files = () => readdir(dashboard.path('shop', 'approvals', 'gift-cards')).then((names) => Promise.all(names.filter((name) => name.endsWith('.json')).map((name) => dashboard.read('shop', `approvals/gift-cards/${name}`))));
  const before = await files();

  await undo(page);
  await expect(page.getByRole('row')).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('list.png'), animations: 'disabled' });
  await page.getByRole('row').getByRole('link', { name: 'Order tracking requirements' }).click();
  await expect(note(page)).toContainText('On which device?');
  await expect(messages(page)).toContainText('Not undone: 1');
  await expect(messages(page)).toContainText(why);
  expect(await files()).toEqual(before);
});

for (const button of ['Approve', 'Reject', 'Request changes'] as const) {
  test(`comments that somebody wrote in VS Code are still there after a decision and its undo: ${button}`, async ({ page, dashboard }) => {
    const { id } = await dashboard.approval('shop', 'order-tracking');
    const comments = [{ id: 'c', type: 'general', comment: 'On which device?', timestamp: '2027-01-01T00:00:00Z' }];
    await writeFile(await fileOf(dashboard, 'order-tracking'), JSON.stringify({ ...JSON.parse(await textOf(dashboard, 'order-tracking')), comments, commentsBefore: [] }));
    await page.goto(`/reviews/${id}`);
    await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: button }).click();
    if (button !== 'Approve') {
      await page.getByRole('dialog').getByRole('textbox').fill('Too early');
      await page.getByRole('dialog').getByRole('button', { name: button === 'Reject' ? 'Reject' : 'Send to agent' }).click();
    }
    await undo(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toBeVisible();
    expect(JSON.parse(await textOf(dashboard, 'order-tracking'))).toMatchObject({ status: 'pending', comments });
  });
}

test('an undo that cannot take back the approved version of the document does not count, and works later', async ({ page, dashboard }) => {
  test.skip(process.platform === 'win32' || process.getuid!() === 0, 'Needs a folder that nobody may write to');
  await approve(page, (await dashboard.approval('shop', 'order-tracking')).id);
  const approved = await textOf(dashboard, 'order-tracking');
  const versions = dashboard.path('shop', 'approvals', 'order-tracking', '.snapshots', 'requirements.md');
  const valid = async () => (JSON.parse(await readFile(join(versions, 'metadata.json'), 'utf8')) as { snapshots: { revoked?: boolean }[] }).snapshots.filter(({ revoked }) => !revoked).length;
  await chmod(versions, 0o555);
  await undo(page);
  await expect(messages(page)).toContainText('Undo did not work');
  await chmod(versions, 0o755);
  expect([await textOf(dashboard, 'order-tracking'), await valid()]).toEqual([approved, 1]);
  await undo(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toBeVisible();
  expect([(await dashboard.approval('shop', 'order-tracking')).status, await valid()]).toEqual(['pending', 0]);
});

test.describe('a lost answer', () => {
  test.use({ allowErrors: [/ERR_CONNECTION_RESET/] });

  test('an undo whose answer is lost can be tried again, and brings the comments back', async ({ page, dashboard }) => {
    const { id } = await dashboard.approval('shop', 'order-tracking');
    await approve(page, id, 'On which device?');
    await page.route('**/batch/undo', async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    }, { times: 1 });
    await undo(page);
    await expect(messages(page)).toContainText('Undo did not work');
    expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');
    await undo(page);
    await expect(note(page)).toContainText('On which device?');
  });
});

withLogin.describe('with accounts', () => {
  withLogin.use({ args: ['--auth', 'accounts'], allowErrors: [/401|500|503/] });

  const historyOf = (dashboard: Dashboard, id: string) => inDatabase(dashboard, (db) => db.prepare('SELECT action FROM review WHERE approvalId = ? ORDER BY id').all(id).map(({ action }) => action));
  /** Another program is in the middle of a change, such as a backup. Everybody can still read. */
  const lock = (dashboard: Dashboard) => {
    const db = new DatabaseSync(join(dashboard.home, 'auth.db'));
    db.exec('BEGIN IMMEDIATE');
    return () => db.close();
  };
  const start = async (browser: Browser, dashboard: Dashboard): Promise<Member> => {
    const admin = await createFirstAdmin(browser, dashboard);
    await dashboard.addProject('shop', await admin.headers());
    return admin;
  };

  withLogin('an undo of a review that is pending again keeps its comments and is not in the history', async ({ dashboard, browser }) => {
    const admin = await start(browser, dashboard);
    const { id } = await dashboard.approval('shop', 'order-tracking');
    await approve(admin.page, id, 'In which language?');
    await (await somebodyElse(dashboard, await admin.headers())).undo('order-tracking');
    // VS Code keeps the comments of a pending review in its file
    const review = { ...JSON.parse(await textOf(dashboard, 'order-tracking')), comments: [{ id: 'c', type: 'general', comment: 'On which device?', timestamp: '2027-01-01T00:00:00Z' }] };
    await writeFile(await fileOf(dashboard, 'order-tracking'), JSON.stringify(review));

    await undo(admin.page);
    await expect(note(admin.page)).toContainText('In which language?');
    expect(JSON.parse(await textOf(dashboard, 'order-tracking'))).toEqual(review);
    expect(historyOf(dashboard, id)).toEqual(['approved', 'undone']);
  });

  withLogin('a decision and an undo that cannot be in the history are not saved, and work later', async ({ dashboard, browser }, testInfo) => {
    const { page } = await start(browser, dashboard);
    const { id } = await dashboard.approval('shop', 'order-tracking');
    const before = await textOf(dashboard, 'order-tracking');
    await page.goto(`/reviews/${id}`);
    await commentOn(page, 'within 500 ms', 'On which device?');
    const decision = page.getByRole('group', { name: 'Decision' });
    const sendChanges = async () => {
      const answer = page.waitForResponse('**/needs-revision');
      await decision.getByRole('button', { name: /^Request changes/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Send to agent' }).click();
      return (await answer).status();
    };

    let release = lock(dashboard);
    expect(await sendChanges()).toBe(503);
    await expect(messages(page)).toContainText('Your decision was not saved');
    await expect(messages(page)).toContainText(LOCKED);
    await page.screenshot({ path: testInfo.outputPath('not-saved.png'), animations: 'disabled' });
    expect(await textOf(dashboard, 'order-tracking')).toBe(before);
    release();
    expect(historyOf(dashboard, id)).toEqual([]);

    await page.keyboard.press('Escape');
    await messages(page).getByRole('button', { name: 'Dismiss' }).click();
    expect(await sendChanges()).toBe(200);
    expect(historyOf(dashboard, id)).toEqual(['needs-revision']);
    const decided = await textOf(dashboard, 'order-tracking');

    release = lock(dashboard);
    const answer = page.waitForResponse('**/batch/undo');
    await undo(page);
    await answer;
    await expect(messages(page)).toContainText('Undo did not work');
    await expect(messages(page)).toContainText(LOCKED);
    expect(await textOf(dashboard, 'order-tracking')).toBe(decided);
    release();
    await undo(page);
    await expect(note(page)).toContainText('On which device?');
    expect(historyOf(dashboard, id)).toEqual(['needs-revision', 'undone']);
    expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');
  });

  /** The dashboard answers nobody while it waits for auth.db. Then VS Code, which does not wait, saves a rejection. */
  const rejectMeanwhile = async (dashboard: Dashboard) => {
    await expect.poll(() => fetch(`${dashboard.url}/api/test`, { signal: AbortSignal.timeout(300) }).then(() => 'answers', () => 'waits'), { intervals: [50] }).toBe('waits');
    const review = JSON.stringify({ ...JSON.parse(await textOf(dashboard, 'order-tracking')), status: 'rejected', response: 'Too early', respondedAt: new Date().toISOString() });
    await writeFile(await fileOf(dashboard, 'order-tracking'), review);
    return review;
  };

  withLogin('a decision in VS Code stays when the dashboard has waited for the history meanwhile', async ({ dashboard, browser }) => {
    const { page } = await start(browser, dashboard);
    const { id } = await dashboard.approval('shop', 'order-tracking');
    await page.goto(`/reviews/${id}`);
    let release = lock(dashboard);
    await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Approve' }).click();
    let review = await rejectMeanwhile(dashboard);
    release();
    await expect(messages(page)).toContainText('Your decision was not saved');
    await expect(messages(page)).toContainText('This review is decided.');
    expect(await textOf(dashboard, 'order-tracking')).toBe(review);
    expect(historyOf(dashboard, id)).toEqual([]);

    await writeFile(await fileOf(dashboard, 'order-tracking'), JSON.stringify({ ...JSON.parse(review), status: 'pending' }));
    await messages(page).getByRole('button', { name: 'Dismiss' }).click();
    await approve(page, id);
    release = lock(dashboard);
    await undo(page);
    review = await rejectMeanwhile(dashboard);
    release();
    await expect(messages(page)).toContainText(SINCE);
    expect(await textOf(dashboard, 'order-tracking')).toBe(review);
    expect(historyOf(dashboard, id)).toEqual(['approved']);
  });

  withLogin('an undo of a list says how many cannot be tried again', async ({ dashboard, browser }, testInfo) => {
    const admin = await start(browser, dashboard);
    const { page } = admin;
    await page.goto('/reviews');
    await approveAll(page);
    await expect(messages(page)).toContainText('Documents approved: 3');
    const other = await somebodyElse(dashboard, await admin.headers());
    await other.undo('gift-cards');
    await other.reject('gift-cards');

    const release = lock(dashboard);
    await undo(page);
    await expect(messages(page)).toContainText('Undo did not work');
    await expect(messages(page)).toContainText(`1: ${SINCE}`);
    await expect(messages(page)).toContainText(`2: ${LOCKED}`);
    await page.screenshot({ path: testInfo.outputPath('mixed.png'), animations: 'disabled' });
    release();
    await messages(page).getByRole('button', { name: 'Undo (2)' }).click();
    await expect(page.getByRole('row')).toHaveCount(3);
    expect((await dashboard.approval('shop', 'gift-cards')).status).toBe('rejected');
  });

  withLogin('a decision that cannot be saved is not in the history either', async ({ dashboard, browser }) => {
    withLogin.skip(process.platform === 'win32' || process.getuid!() === 0, 'Needs a folder that nobody may write to');
    const { page } = await start(browser, dashboard);
    const { id } = await dashboard.approval('shop', 'order-tracking');
    const folder = dashboard.path('shop', 'approvals', 'order-tracking');
    await page.goto(`/reviews/${id}`);
    await chmod(folder, 0o555);
    await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Approve' }).click();
    await expect(messages(page)).toContainText('Your decision was not saved');
    await chmod(folder, 0o755);
    expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');
    expect(historyOf(dashboard, id)).toEqual([]);

    // The same for its undo, which can be tried again
    await messages(page).getByRole('button', { name: 'Dismiss' }).click();
    await approve(page, id, 'On which device?');
    await chmod(folder, 0o555);
    await undo(page);
    await expect(messages(page)).toContainText('Undo did not work');
    await chmod(folder, 0o755);
    expect(historyOf(dashboard, id)).toEqual(['approved']);
    await undo(page);
    await expect(note(page)).toContainText('On which device?');
    expect(historyOf(dashboard, id)).toEqual(['approved', 'undone']);
  });

  withLogin('a request of an agent that cannot be in the history is not made, so it can ask again', async ({ dashboard, browser }) => {
    const admin = await start(browser, dashboard);
    const { token } = JSON.parse((await call(dashboard.url, 'POST', '/api/auth/tokens', await admin.headers(), { name: 'agent', password: PASSWORD })).body) as { token: string };
    const agent = await connect(dashboard.url, token);
    const ask = async () => JSON.stringify(await agent.callTool({ name: 'approvals', arguments: {
      projectPath: join(dashboard.root, 'shop'), action: 'request', title: 'Saved addresses', filePath: '.spec-workflow/specs/saved-addresses/requirements.md', type: 'document', category: 'spec', categoryName: 'saved-addresses',
    } }));
    const requests = () => readdir(dashboard.path('shop', 'approvals', 'saved-addresses')).then((names) => names.filter((name) => name.endsWith('.json')));
    const release = lock(dashboard);
    expect(await ask()).toContain('The history cannot be written right now');
    release();
    expect(await requests()).toEqual([]);
    expect(await ask()).toContain('created successfully');
    await agent.close();
    const [file, ...others] = await requests();
    expect(others).toEqual([]);
    expect(historyOf(dashboard, file!.replace('.json', ''))).toEqual(['requested']);
  });

  withLogin('a list that cannot be in the history waits once, and not for each review', async ({ dashboard, browser }, testInfo) => {
    const { page } = await start(browser, dashboard);
    await page.goto('/reviews');
    const release = lock(dashboard);
    const answer = page.waitForResponse('**/batch/approve');
    await approveAll(page);
    const from = Date.now();
    await (await answer).finished();
    const waited = Date.now() - from;
    release();
    await expect(messages(page)).toContainText('Not saved: 3');
    await expect(messages(page)).toContainText(LOCKED);
    await page.screenshot({ path: testInfo.outputPath('list-not-saved.png'), animations: 'disabled' });
    for (const spec of ['order-tracking', 'gift-cards', 'steering']) expect((await dashboard.approval('shop', spec)).status).toBe('pending');
    expect(waited).toBeLessThan(9_000);
  });
});
