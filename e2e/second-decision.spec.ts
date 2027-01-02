import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { accept, call, createFirstAdmin, inDatabase, invite, test as withLogin } from './helpers/login';
import { expect, test } from './helpers/test';

// The browser logs the refusal
test.use({ allowErrors: [/422/] });

const DECIDED = 'This review is decided.';

/** All that is stored about the reviews of one spec: requests, decisions and document versions. */
async function stored(dashboard: Dashboard, spec: string): Promise<Record<string, string>> {
  const dir = dashboard.path('shop', 'approvals', spec);
  const files = (await readdir(dir, { recursive: true })).filter((name) => name.endsWith('.json')).sort();
  return Object.fromEntries(await Promise.all(files.map(async (name) => [name, await readFile(join(dir, name), 'utf8')])));
}
const statusOf = async (dashboard: Dashboard, spec: string) => (await dashboard.approval('shop', spec)).status;

async function open(page: Page, id: string) {
  await page.goto(`/reviews/${id}`);
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
}
async function decide(page: Page, button: 'Approve' | 'Request changes' | 'Reject', text = '') {
  await page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: button }).click();
  if (button === 'Approve') return;
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(text);
  await dialog.getByRole('button', { name: button === 'Reject' ? 'Reject' : 'Send to agent' }).click();
}

for (const button of ['Approve', 'Request changes', 'Reject'] as const) {
  test(`an open page that missed a decision cannot replace it: ${button}`, async ({ page, context, dashboard }, testInfo) => {
    const { id } = await dashboard.approval('shop', 'order-tracking');
    // The live update never arrives
    await page.routeWebSocket(/./, () => undefined);
    await open(page, id);
    const other = await context.newPage();
    await open(other, id);
    await decide(other, 'Approve');
    await expect.poll(() => statusOf(dashboard, 'order-tracking')).toBe('approved');
    const before = await stored(dashboard, 'order-tracking');

    await decide(page, button, 'Too early');
    const messages = page.getByRole('region', { name: 'Messages' });
    await expect(messages).toContainText('Your decision was not saved');
    await expect(messages).toContainText(DECIDED);
    // The page has caught up, so there is nothing left to decide
    await expect(page.getByRole('group', { name: 'Decision' })).toHaveCount(0);
    expect(await stored(dashboard, 'order-tracking')).toEqual(before);
    await page.screenshot({ path: testInfo.outputPath('refused.png'), animations: 'disabled' });
  });
}

test('a list with a decided row leaves that one alone and says so', async ({ page, context, dashboard }, testInfo) => {
  await page.routeWebSocket(/./, () => undefined);
  await page.goto('/reviews');
  await expect(page.getByRole('row')).toHaveCount(4);
  const other = await context.newPage();
  await open(other, (await dashboard.approval('shop', 'gift-cards')).id);
  await decide(other, 'Approve');
  await expect.poll(() => statusOf(dashboard, 'gift-cards')).toBe('approved');
  const before = await stored(dashboard, 'gift-cards');

  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('group', { name: 'Selected rows' }).getByRole('button', { name: 'Reject' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reject the selected documents (3)?' });
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Wrong direction');
  await dialog.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByText('Documents rejected: 2')).toBeVisible();
  await expect(page.getByText(`Not saved: 1 · ${DECIDED}`)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('list.png'), animations: 'disabled' });
  expect(await stored(dashboard, 'gift-cards')).toEqual(before);
  expect([await statusOf(dashboard, 'steering'), await statusOf(dashboard, 'order-tracking')]).toEqual(['rejected', 'rejected']);

  // Undo is about what this page decided, and not about the decision of the other one
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('row')).toHaveCount(3);
  expect(await stored(dashboard, 'gift-cards')).toEqual(before);
  expect([await statusOf(dashboard, 'steering'), await statusOf(dashboard, 'order-tracking')]).toEqual(['pending', 'pending']);
});

test('of many decisions at the same moment one counts', async ({ dashboard }, testInfo) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  const base = `/api/projects/${await dashboard.addProject('shop')}/approvals`;
  const actions = ['approve', 'reject', 'needs-revision'] as const;
  const send = (path: string, body: object) => call(dashboard.url, 'POST', `${base}/${path}`, {}, body);
  const answers = await Promise.all(Array.from({ length: 30 }, async (_, index) => {
    const response = `Decision ${index}`;
    const isBatch = index % 2 === 1;
    const action = actions[Math.floor(index / 2) % (isBatch ? 2 : 3)]!;
    const { status, body } = await (isBatch ? send(`batch/${action}`, { ids: [id], response }) : send(`${id}/${action}`, { response }));
    const { failed } = JSON.parse(body) as { failed?: { reason?: string }[] };
    return { response, action, isBatch, status, reason: failed?.[0]?.reason };
  }));
  const saved = await dashboard.approval('shop', 'order-tracking');
  await writeFile(testInfo.outputPath('answers.json'), JSON.stringify({ answers, saved }, null, 1));
  const won = answers.filter(({ isBatch, status, reason }) => status === 200 && !(isBatch && reason));
  expect(won).toHaveLength(1);
  expect(saved.response).toBe(won[0]!.response);
  for (const { isBatch, status, reason } of answers.filter((answer) => answer !== won[0])) expect([status, reason]).toEqual(isBatch ? [200, 'decided'] : [422, undefined]);
  // Only the winner has left a version of the document, and a rejection leaves none
  const versions = JSON.parse((await call(dashboard.url, 'GET', `${base}/${id}/snapshots`)).body) as unknown[];
  expect(versions).toHaveLength(won[0]!.action === 'reject' ? 0 : 1);
});

test('after an undo, and for the next request about the document, a decision counts again', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await open(page, id);
  await decide(page, 'Approve');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order tracking requirements' })).toBeVisible();
  await expect.poll(() => statusOf(dashboard, 'order-tracking')).toBe('pending');
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await decide(page, 'Request changes', 'Name the audience');
  await expect.poll(() => dashboard.approval('shop', 'order-tracking')).toMatchObject({ status: 'needs-revision', comments: [{ comment: 'Name the audience' }] });

  // The agent revises the document and asks again, with a request of its own
  await dashboard.write('shop', 'specs/order-tracking/requirements.md', '# Requirements\n\nFor shoppers.\n');
  const next = await dashboard.requestApproval('shop', { spec: 'order-tracking', doc: 'requirements', title: 'Order tracking, revised', hoursAgo: 0 });
  await open(page, next);
  await expect(page.getByText('For shoppers.')).toBeVisible();
  await decide(page, 'Approve');
  await expect.poll(async () => JSON.parse((await stored(dashboard, 'order-tracking'))[`${next}.json`]!).status).toBe('approved');
  expect(JSON.parse((await stored(dashboard, 'order-tracking'))[`${id}.json`]!).status).toBe('needs-revision');
});

withLogin.describe('two people', () => {
  withLogin.use({ args: ['--auth', 'accounts'], allowErrors: [/401|422/] });

  withLogin('who decide at the same moment get one decision, and the other one is told', async ({ dashboard, browser }, testInfo) => {
    const admin = await createFirstAdmin(browser, dashboard);
    await dashboard.addProject('shop', await admin.headers());
    const tom = await accept(browser, dashboard, await invite(admin, 'Tom Berg', 'tom', 'Reviewer'), 'the password of tom');
    const { id } = await dashboard.approval('shop', 'order-tracking');
    const people = [{ of: admin.page, name: 'Priya Shah', status: 'approved' }, { of: tom.page, name: 'Tom Berg', status: 'rejected' }];

    // Both decisions leave together, once both are made
    let release = () => {};
    const both = new Promise<void>((resolve) => (release = resolve));
    let waiting = 0;
    for (const { of } of people) {
      await open(of, id);
      await of.route(/\/approvals\/[^/]+\/(?:approve|reject)$/, async (route) => {
        if (++waiting === people.length) release();
        await both;
        await route.continue();
      });
    }
    const answers = people.map(({ of }) => of.waitForResponse(/\/approvals\/[^/]+\/(?:approve|reject)$/));
    await decide(admin.page, 'Approve');
    await decide(tom.page, 'Reject', 'Too early');
    const codes = await Promise.all(answers.map(async (answer) => (await answer).status()));
    expect(codes.toSorted()).toEqual([200, 422]);
    const winner = people[codes.indexOf(200)]!;
    const loser = people[codes.indexOf(422)]!;
    await expect(loser.of.getByText('Your decision was not saved')).toBeVisible();
    await loser.of.screenshot({ path: testInfo.outputPath('told.png'), animations: 'disabled' });
    expect(await statusOf(dashboard, 'order-tracking')).toBe(winner.status);
    expect(inDatabase(dashboard, (db) => db.prepare('SELECT person, action FROM review WHERE approvalId = ?').all(id))).toEqual([{ person: winner.name, action: winner.status }]);
  });
});
