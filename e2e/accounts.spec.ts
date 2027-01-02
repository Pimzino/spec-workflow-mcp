import { readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { Browser, Page } from '@playwright/test';
import { ApprovalStorage } from '../src/dashboard/approval-storage';
import type { Dashboard } from './helpers/dashboard';
import { accept, call, codeIn, connect, cookieOf, createFirstAdmin, inDatabase, invite, makeOlder, PASSWORD, REFUSED, setPassword, shoot, signIn, test, type Member } from './helpers/login';
import { holdAnswer } from './helpers/network';
import { DIST } from './helpers/program';
import { expect } from './helpers/test';

test.use({ args: ['--auth', 'accounts'] });

const TOM = 'the password of tom';
const UNSURE = 'No answer came, so your new password may count already. When you sign in, try the new one first, then the old one.';
const LENA = 'the password of lena';

/** Sends a request as a person. */
const as = async (member: Member, dashboard: Dashboard, method: string, path: string, body?: unknown) => call(dashboard.url, method, path, await member.headers(), body);
const people = async (admin: Member, dashboard: Dashboard) =>
  JSON.parse((await as(admin, dashboard, 'GET', '/api/auth/people')).body) as { id: string; username: string; role: string; hasPassword: boolean }[];
const idOf = async (admin: Member, dashboard: Dashboard, username: string) => (await people(admin, dashboard)).find((person) => person.username === username)!.id;

async function createToken(member: Member, dashboard: Dashboard, name: string): Promise<string> {
  const reply = await as(member, dashboard, 'POST', '/api/auth/tokens', { name, password: member.password });
  expect(reply.status, reply.body).toBe(200);
  return (JSON.parse(reply.body) as { token: string }).token;
}

/** Sends the headers and half of the body, and the rest with `finish`. */
function sendSlowly(dashboard: Dashboard, method: string, path: string, headers: Record<string, string>) {
  const body = JSON.stringify({ response: 'Approved' });
  const { port } = new URL(dashboard.url);
  let status: (code: number) => void;
  const answer = new Promise<number>((resolve) => (status = resolve));
  const sent = request({ agent: false, host: '127.0.0.1', port, method, path, headers: { ...headers, host: `localhost:${port}`, 'content-type': 'application/json', 'content-length': body.length } }, (reply) => status(reply.statusCode!));
  sent.write(body.slice(0, 5));
  return { finish: () => (sent.end(body.slice(5)), answer) };
}

const signInOn = async (page: Page, username: string, password: string) => {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
};

test.describe('a team', () => {
  test.use({ args: [] });

  test('from no login to accounts: the first admin, a reviewer and a viewer', async ({ page, dashboard, browser }, testInfo) => {
    test.slow();
    const shot = async (of: Page, name: string) => {
      await of.waitForTimeout(300); // Colours and dialogs fade in
      await of.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    };
    await dashboard.addProject('shop');
    await page.goto('/settings/login');
    await page.getByRole('radio', { name: 'Accounts' }).check();
    await shot(page, '01-choose');
    await page.getByRole('button', { name: 'Turn on accounts' }).click();
    // Not "to create the first account": the warning before the click says that too
    await expect(page.getByText('The login is on.')).toBeVisible();
    await shot(page, '02-get-the-link');
    // Nobody gets data, and there is nobody to sign in as
    expect((await call(dashboard.url, 'GET', '/api/projects/list')).status).toBe(401);
    expect((await signIn(dashboard, PASSWORD, {}, 'admin')).status).toBe(401);
    expect(dashboard.log).toContain('Open this link to create the first account.');

    const command = dashboard.run(['--auth-link']);
    expect(command.text).toContain('create the first account');
    // Names have rules, and a mistake does not use up the link
    await page.goto(`/setup#${codeIn(command.text)}`);
    await page.getByLabel('Name', { exact: true }).fill('Priya Shah');
    await page.getByLabel('Username').fill('priya shah');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('2 to 30 characters');
    await expect(page.getByLabel('Username')).toBeFocused();
    await shot(page, '03-first-admin');
    await page.goto('about:blank');
    const admin = await createFirstAdmin(browser, dashboard, command.text);
    await expect(admin.page.getByText('Connected', { exact: true })).toBeVisible();

    const toTom = await invite(admin, 'Tom Berg', 'tom', 'Reviewer');
    await expect(admin.page.getByRole('heading', { name: /works only on this computer$/ })).toBeVisible();
    await shot(admin.page, '04-invitation');
    await expect(admin.page.getByRole('row', { name: /Tom Berg/ })).toContainText('Link not used yet');
    const toLena = await invite(admin, 'Lena Novak', 'lena', 'Viewer');
    // A name that exists, in another spelling
    await admin.page.getByRole('button', { name: 'Add person' }).click();
    const dialog = admin.page.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill('Another Tom');
    await dialog.getByLabel('Username').fill('TOM');
    await dialog.getByLabel('Your dashboard password').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Create link' }).click();
    await expect(dialog.getByText('Somebody has this username already.')).toBeVisible();
    await shot(admin.page, '04-add-person');
    await admin.page.keyboard.press('Escape');

    const tom = await accept(browser, dashboard, toTom, TOM);
    const lena = await accept(browser, dashboard, toLena, LENA);
    await admin.page.goto(toTom);
    await expect(admin.page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();

    // A viewer reads everything and is offered nothing else
    const offers = async ({ page }: Member) => {
      const seen: Record<string, number> = {};
      const count = async (path: string, ready: RegExp | string, names: RegExp[]) => {
        await page.goto(path);
        // Not in the side bar, which is there earlier
        await expect(page.getByRole('main').getByText(ready).first()).toBeVisible();
        for (const name of names) seen[`${path} ${name.source}`] = await page.getByRole('button', { name }).or(page.getByRole('checkbox', { name })).count();
      };
      const { id } = await dashboard.approval('shop', 'order-tracking');
      await count(`/reviews/${id}`, 'to trust', [/^Approve$/, /^Reject$/, /^Request changes$/, /^General comment$/]);
      await count('/reviews', 'Gift cards design', [/^Select /]);
      await count('/specs', 'Gift cards', [/^Actions for/, /^Select /]);
      await count('/specs/gift-cards/requirements', 'to trust', [/^Edit$/, /^Actions for/]);
      await count('/steering/tech', 'not written yet', [/^Write document$/]);
      await count('/tasks', 'Build the payment form', [/^Status of task/]);
      await count('/projects', 'shop', [/^Actions for/]);
      await count('/automation', 'No jobs', [/^New job$/]);
      return seen;
    };
    const [ofAdmin, ofTom, ofLena] = [await offers(admin), await offers(tom), await offers(lena)];
    await writeFile(testInfo.outputPath('offers.json'), JSON.stringify({ admin: ofAdmin, reviewer: ofTom, viewer: ofLena }, null, 1));
    expect(Object.entries(ofAdmin).filter(([, count]) => count === 0)).toEqual([]);
    expect(Object.entries(ofLena).filter(([, count]) => count > 0)).toEqual([]);
    expect(Object.entries(ofTom).filter(([, count]) => count === 0).map(([name]) => name)).toEqual(['/projects ^Actions for', '/automation ^New job$']);

    // Settings: what is not for a role is not there, also with the address
    for (const [member, sections] of [[admin, ['Login', 'People', 'Access tokens']], [tom, ['Access tokens']], [lena, []]] as const) {
      await member.page.goto('/settings');
      await expect(member.page.getByRole('link', { name: 'Appearance' })).toBeVisible();
      for (const name of ['Login', 'People', 'Access tokens']) await expect(member.page.getByRole('link', { name, exact: true })).toHaveCount((sections as readonly string[]).includes(name) ? 1 : 0);
      if (member === admin) continue;
      await member.page.goto('/settings/people');
      await expect(member.page).toHaveURL(/\/settings$/);
    }
    await lena.page.goto('/connect');
    await expect(lena.page.getByText('Viewers cannot have one.')).toBeVisible();

    // The reviewer decides with the keyboard. The history says who.
    const { id } = await dashboard.approval('shop', 'order-tracking');
    await tom.page.goto(`/reviews/${id}`);
    await expect(tom.page.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await shot(tom.page, '05-reviewer');
    await tom.page.keyboard.press('a');
    await expect.poll(async () => (await dashboard.approval('shop', 'order-tracking')).status).toBe('approved');
    await lena.page.goto('/reviews');
    await lena.page.getByRole('link', { name: 'Gift cards design' }).click();
    await expect(lena.page.locator('.doc')).toBeVisible();
    await expect(lena.page.getByText('To decide, ask an admin for the role Reviewer.')).toBeVisible();
    await shot(lena.page, '06-viewer');
    await lena.page.keyboard.press('a');
    await lena.page.keyboard.press('x');
    await expect(lena.page.locator('dialog[open]')).toHaveCount(0);
    expect((await dashboard.approval('shop', 'gift-cards')).status).toBe('pending');
    await admin.page.goto('/specs/order-tracking/history');
    await expect(admin.page.getByRole('row', { name: /Approved/ })).toContainText('Tom Berg');
    await shot(admin.page, '07-history');

    await admin.page.goto('/settings/people');
    await expect(admin.page.getByRole('row', { name: /Tom Berg/ })).toBeVisible();
    for (const colorScheme of ['light', 'dark'] as const) {
      await admin.page.emulateMedia({ colorScheme });
      await shot(admin.page, `08-people-${colorScheme}`);
      await admin.page.setViewportSize({ width: 390, height: 844 });
      await shot(admin.page, `08-people-phone-${colorScheme}`);
      await admin.page.setViewportSize({ width: 1440, height: 900 });
    }
    // The account menu, with the keyboard alone
    await tom.page.goto('/');
    const menu = tom.page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' });
    await menu.focus();
    await tom.page.keyboard.press('Enter');
    await expect(tom.page.getByRole('menuitem', { name: 'Change password' })).toBeFocused();
    await shot(tom.page, '09-account-menu');
    await tom.page.keyboard.press('ArrowDown');
    await tom.page.keyboard.press('Enter');
    await expect(tom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(tom.page.getByLabel('Username')).toBeFocused();
    await shot(tom.page, '10-sign-in');
    await signInOn(tom.page, 'Tom', TOM);
    await expect(menu).toBeVisible();
    const log = await readFile(join(dashboard.home, 'audit.log'), 'utf8');
    expect(log).toMatch(/"person":"tom","action":"POST \/api\/projects\/[^"]+\/approve"/);
    expect(log).toMatch(/"person":"priya","action":"POST \/api\/auth\/people".*"about":"tom: reviewer"/);
    for (const secret of [PASSWORD, TOM, LENA, toTom.split('#')[1]!]) expect(log + dashboard.log).not.toContain(secret);
  });
});

test('wrong names and passwords look the same, and the password for a new admin counts like a sign-in', async ({ dashboard, browser, page }, testInfo) => {
  test.slow();
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const toTom = await invite(admin, 'Tom Berg', 'tom', 'Reviewer'); // Has no password yet
  const answers: Record<string, string[]> = {};
  const times: Record<string, number[]> = {};
  for (const username of ['priya', 'tom', 'nobody', 'x y']) {
    answers[username] = [];
    times[username] = [];
    for (let i = 0; i < 6; i++) {
      const start = performance.now();
      const { status, body } = await signIn(dashboard, 'not the password', {}, username);
      times[username].push(Math.round(performance.now() - start));
      answers[username].push(`${status} ${body.replace(/\d+ seconds/, 'n seconds')}`);
    }
  }
  await writeFile(testInfo.outputPath('answers.json'), JSON.stringify({ answers, times }, null, 1));
  for (const username of ['tom', 'nobody', 'x y']) expect(answers[username]).toEqual(answers.priya);
  expect(answers.priya![4]).toContain('401');
  expect(answers.priya![5]).toContain('429');
  // Without that work, a name that nobody has would answer in about a millisecond
  const fastest = (username: string) => Math.min(...times[username]!.slice(0, 5));
  for (const username of ['tom', 'nobody', 'x y']) expect(fastest(username)).toBeGreaterThan(fastest('priya') / 3);

  await page.goto('/');
  // On a slow computer, the wait from above is over by now. One more wrong password starts the next one.
  inDatabase(dashboard, (db) => db.exec('UPDATE try SET until = 0'));
  expect((await signIn(dashboard, 'not the password', {}, 'priya')).status).toBe(401);
  await signInOn(page, 'priya', 'not the password');
  await expect(page.getByRole('alert')).toContainText('Too many tries.');
  await page.getByText('Forgot the password?').click();
  await expect(page.getByText('--auth-link priya').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('too-many.png') });

  // The browser of the admin has its own count. Wrong passwords for a new admin use it up.
  const tom = await idOf(admin, dashboard, 'tom');
  const promote = (password?: string) => as(admin, dashboard, 'PUT', `/api/auth/people/${tom}`, { role: 'admin', password });
  expect((await promote()).status).toBe(401);
  for (let i = 0; i < 2; i++) expect((await promote('not the password')).status).toBe(401);
  expect((await as(admin, dashboard, 'POST', '/api/auth/people', { name: 'Eve', username: 'eve', role: 'admin', password: 'wrong' })).status).toBe(401);
  expect((await as(admin, dashboard, 'POST', '/api/auth/password', { current: 'wrong', password: 'something entirely new' })).status).toBe(401);
  expect((await promote('not the password')).status).toBe(401);
  expect((await promote(PASSWORD)).status).toBe(429);
  expect((await signIn(dashboard, PASSWORD, await admin.headers(), 'priya')).status).toBe(429);
  expect((await people(admin, dashboard)).map(({ username, role }) => [username, role])).toEqual([['priya', 'admin'], ['tom', 'reviewer']]);

  // On the page
  inDatabase(dashboard, (db) => db.exec('DELETE FROM try'));
  await admin.page.goto('/settings/people');
  await admin.page.getByLabel('Role of Tom Berg').selectOption('Admin');
  const dialog = admin.page.getByRole('dialog');
  await expect(dialog.getByLabel('Your dashboard password')).toBeFocused();
  await dialog.getByLabel('Your dashboard password').fill('wrong');
  await admin.page.keyboard.press('Enter');
  await expect(dialog.getByText('Wrong password.')).toBeVisible();
  await admin.page.screenshot({ path: testInfo.outputPath('make-admin.png') });
  await dialog.getByLabel('Your dashboard password').fill(PASSWORD);
  await admin.page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(admin.page.getByLabel('Role of Tom Berg')).toHaveValue('admin');
  // The link from before did not need a password, so it must not get somebody in as an admin
  const before = await call(dashboard.url, 'POST', '/api/auth/link/person', { origin: dashboard.url }, { code: toTom.split('#')[1] });
  expect(before.status).toBe(410);
  // Nor can a session alone let somebody in, who would then have a password for everything else
  expect((await as(admin, dashboard, 'POST', '/api/auth/people', { name: 'Eve', username: 'eve', role: 'viewer' })).status).toBe(401);
  // Or remove an admin or change one
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${tom}`, {})).status).toBe(401);
  expect((await as(admin, dashboard, 'PUT', `/api/auth/people/${tom}`, { role: 'viewer' })).status).toBe(401);
  expect((await as(admin, dashboard, 'POST', `/api/auth/people/${tom}/link`, {})).status).toBe(401);
  expect((await as(admin, dashboard, 'POST', `/api/auth/people/${tom}/link`, { password: PASSWORD })).status).toBe(200);
});

test('a removed person and a changed role count at once, in open tabs and for agents', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  const admin = await createFirstAdmin(browser, dashboard);
  const projectId = await dashboard.addProject('shop', await admin.headers());
  const tom = await accept(browser, dashboard, await invite(admin, 'Tom Berg', 'tom', 'Reviewer'), TOM);
  const lena = await accept(browser, dashboard, await invite(admin, 'Lena Novak', 'lena', 'Reviewer'), LENA);
  const ofTom = await connect(dashboard.url, await createToken(tom, dashboard, 'Agent of Tom'));
  const ofLena = await connect(dashboard.url, await createToken(lena, dashboard, 'Agent of Lena'));
  const guide = { name: 'spec-workflow-guide', arguments: { projectPath: join(dashboard.root, 'shop') } };
  for (const client of [ofTom, ofLena]) expect((await client.callTool(guide)).isError).toBeFalsy();

  // An admin sees everybody's tokens, and the others only their own
  await admin.page.goto('/settings/tokens');
  await expect(admin.page.getByRole('row', { name: /Agent of Tom/ })).toContainText('Tom Berg');
  await expect(admin.page.getByRole('row', { name: /Agent of Lena/ })).toContainText('Lena Novak');
  await admin.page.screenshot({ path: testInfo.outputPath('tokens-of-everybody.png') });
  const tokens = JSON.parse((await as(admin, dashboard, 'GET', '/api/auth/tokens')).body) as { id: string; owner: string }[];
  expect(JSON.parse((await as(tom, dashboard, 'GET', '/api/auth/tokens')).body)).toHaveLength(1);
  expect((await as(tom, dashboard, 'DELETE', `/api/auth/tokens/${tokens.find(({ owner }) => owner === 'Lena Novak')!.id}`)).status).toBe(404);

  // Lena writes while her role changes. The text stays, but she cannot save it any more.
  await lena.page.goto('/specs/gift-cards/requirements');
  await lena.page.getByRole('button', { name: 'Edit' }).click();
  const field = lena.page.getByRole('textbox', { name: 'Markdown of Requirements' });
  await field.press('ControlOrMeta+a');
  await field.pressSequentially('My own words');
  await admin.page.goto('/settings/people');
  await admin.page.getByLabel('Role of Lena Novak').selectOption('Viewer');
  await expect(admin.page.getByText('New role of Lena Novak: Viewer')).toBeVisible();
  await expect(lena.page.getByRole('button', { name: 'Lena Novak, Viewer. Account menu' })).toBeVisible();
  await expect(field).toHaveValue('My own words');
  await lena.page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(lena.page.getByText('Your role does not allow this.')).toBeVisible();
  expect(await dashboard.read('shop', 'specs/gift-cards/requirements.md')).not.toContain('My own words');
  await expect(lena.page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(ofLena.callTool(guide)).rejects.toThrow(/403|viewer/);
  expect((await as(lena, dashboard, 'POST', '/api/auth/tokens', { name: 'again', password: LENA })).status).toBe(403);

  // Tom has begun to send something, and is removed before the rest of it arrives
  const { id: review } = await dashboard.approval('shop', 'order-tracking');
  const slow = sendSlowly(dashboard, 'POST', `/api/projects/${projectId}/approvals/${review}/approve`, await tom.headers());

  // Tom is removed while his tab is open
  await tom.page.goto('/');
  await expect(tom.page.getByText('Connected', { exact: true })).toBeVisible();
  const headers = await tom.headers();
  await admin.page.getByRole('button', { name: 'Actions for Tom Berg' }).click();
  await admin.page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(admin.page.getByText('What they decided stays in the history.')).toBeVisible();
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(tom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 5_000 });
  await expect(admin.page.getByRole('row', { name: /Tom Berg/ })).toHaveCount(0);
  expect((await call(dashboard.url, 'GET', `/api/projects/${projectId}/specs`, headers)).status).toBe(401);
  await expect(ofTom.callTool(guide)).rejects.toThrow(/401|needs a token/);
  expect(await slow.finish()).toBe(401);
  expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');
  expect((await signIn(dashboard, TOM, {}, 'tom')).status).toBe(401);
  expect(inDatabase(dashboard, (db) => ['session', 'token', 'account', 'link'].map((table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} LEFT JOIN user ON user.id = userId WHERE user.id IS NULL`).get()!.n))).toEqual([0, 0, 0, 0]);
  for (const client of [ofTom, ofLena]) await client.close();
});

test('one admin with a password always stays, also when two remove each other at the same moment', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const remove = async (member: Member, id: string) => (await as(member, dashboard, 'DELETE', `/api/auth/people/${id}`, { password: PASSWORD })).status;
  const demote = async (member: Member, id: string) => (await as(member, dashboard, 'PUT', `/api/auth/people/${id}`, { role: 'viewer', password: PASSWORD })).status;
  // Alone, and with a second admin who has no password yet
  const me = await idOf(admin, dashboard, 'priya');
  expect([await remove(admin, me), await demote(admin, me)]).toEqual([409, 409]);
  let link = await invite(admin, 'Tom Berg', 'tom', 'Admin');
  expect([await remove(admin, me), await demote(admin, me)]).toEqual([409, 409]);

  const rounds: Record<string, unknown>[] = [];
  let first = { member: admin, username: 'priya' };
  for (const [round, act] of [remove, demote, remove, demote].entries()) {
    const username = round === 0 ? 'tom' : `admin${round}`;
    if (round > 0) link = await invite(first.member, `Admin ${round}`, username, 'Admin');
    const second = { member: await accept(browser, dashboard, link, PASSWORD), username };
    const [a, b] = [await idOf(first.member, dashboard, first.username), await idOf(first.member, dashboard, username)];
    const statuses = await Promise.all([act(first.member, b), act(second.member, a)]);
    const left = inDatabase(dashboard, (db) => db.prepare("SELECT username FROM user WHERE role = 'admin'").all());
    rounds.push({ act: act === remove ? 'remove' : 'demote', statuses, left });
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(left).toHaveLength(1);
    const [winner, loser] = statuses[0] === 200 ? [first, second] : [second, first];
    await loser.member.context.close();
    first = winner;
  }
  await writeFile(testInfo.outputPath('rounds.json'), JSON.stringify(rounds, null, 1));
});

test('what one person has not sent is not there for the next one in the same browser', async ({ dashboard, browser, page }, testInfo) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  await accept(browser, dashboard, await invite(admin, 'Tom Berg', 'tom', 'Reviewer'), TOM);
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await page.goto(`/reviews/${id}`);
  await signInOn(page, 'tom', TOM);
  await page.getByRole('button', { name: 'General comment' }).click();
  await page.getByRole('textbox', { name: 'Your comment' }).fill('Only for the eyes of Tom');
  await page.getByRole('button', { name: 'Add comment' }).click();
  await page.goto('/specs/gift-cards/requirements');
  await page.getByRole('button', { name: 'Edit' }).click();
  const field = page.getByRole('textbox', { name: 'Markdown of Requirements' });
  await field.press('ControlOrMeta+a');
  await field.pressSequentially('A secret draft of Tom');
  inDatabase(dashboard, (db) => db.exec('DELETE FROM session'));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your unsaved text is still there.')).toBeVisible();
  await signInOn(page, 'priya', PASSWORD);
  await expect(page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(field).toHaveCount(0);
  await page.goto(`/reviews/${id}`);
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await expect(page.getByText('Only for the eyes of Tom')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('another-person.png') });
  // The admin tries a link in another tab. The first tab does not go on under the name of the admin.
  const link = await invite({ page } as Member, 'Lena Novak', 'lena', 'Reviewer');
  const other = await page.context().newPage();
  await other.goto(link);
  await other.getByLabel('Password', { exact: true }).fill(LENA);
  await other.getByRole('button', { name: 'Set password' }).click();
  await expect(page.getByRole('button', { name: 'Lena Novak, Reviewer. Account menu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'People' })).toHaveCount(0);
  await other.close();
  // Tom finds the comment again
  await page.goto(`/reviews/${id}`);
  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await signInOn(page, 'tom', TOM);
  await expect(page.getByText('Only for the eyes of Tom')).toBeVisible();
});

test('a new password, by oneself and with the command, ends the other sessions', async ({ dashboard, browser, page }, testInfo) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const link = await invite(admin, 'Tom Berg', 'tom', 'Reviewer');
  // A newer invitation replaces the one that got lost
  await admin.page.getByRole('button', { name: 'Actions for Tom Berg' }).click();
  await admin.page.getByRole('menuitem', { name: 'New invitation link' }).click();
  await admin.page.getByLabel('Your dashboard password').fill(PASSWORD);
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Create link' }).click();
  await expect(admin.page.getByText('/setup#')).not.toHaveText(link);
  const newer = await admin.page.getByText('/setup#').innerText();
  const origin = { origin: dashboard.url };
  expect((await call(dashboard.url, 'POST', '/api/auth/link/person', origin, { code: link.split('#')[1] })).status).toBe(410);
  const tom = await accept(browser, dashboard, newer, TOM);

  await page.goto('/');
  await signInOn(page, 'tom', TOM);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await tom.page.getByRole('button', { name: /Account menu/ }).click();
  await tom.page.getByRole('menuitem', { name: 'Change password' }).click();
  const dialog = tom.page.getByRole('dialog');
  await expect(dialog.getByLabel('Current password')).toBeFocused();
  await dialog.getByLabel('Current password').fill('wrong');
  await dialog.getByLabel('New password').fill('short');
  await tom.page.keyboard.press('Enter');
  await expect(dialog.getByText('Use at least 12 characters.')).toBeVisible();
  await dialog.getByLabel('New password').fill('a better password of tom');
  await tom.page.keyboard.press('Enter');
  await expect(dialog.getByText('Wrong password.')).toBeVisible();
  await expect(dialog.getByLabel('Current password')).toBeFocused();
  await tom.page.screenshot({ path: testInfo.outputPath('change-password.png') });
  await dialog.getByLabel('Current password').fill(TOM);
  await tom.page.keyboard.press('Enter');
  await expect(tom.page.getByText('Password changed')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await tom.page.reload();
  await expect(tom.page.getByText('Connected', { exact: true })).toBeVisible();

  // The command needs to know whose password it is
  expect(dashboard.run(['--auth-link'])).toMatchObject({ code: 1, text: expect.stringContaining('The usernames are: priya, tom') });
  expect(dashboard.run(['--auth-link', 'nobody']).code).toBe(1);
  const { code, text } = dashboard.run(['--auth-link', 'Priya']);
  expect(code).toBe(0);
  expect(text).toContain('set the password of priya');
  await page.goto(`/setup#${codeIn(text)}`);
  await expect(page.getByText('For Priya Shah. Your username is priya.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('new-password.png') });
  await page.getByLabel('Password', { exact: true }).fill('a better password of priya');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
  await expect(admin.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

/** Opens the page on a port that keeps the answer to `request`, in the browser of this person. */
async function openSlowly({ page }: Member, dashboard: Dashboard, request: string) {
  const slow = await holdAnswer(Number(new URL(dashboard.url).port), request);
  const url = `http://localhost:${slow.port}`;
  await page.goto(url);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  return { ...slow, url };
}

/** Until the dashboard has the new password and has ended the sessions, so only its answer is missing. */
async function startPasswordChange({ page }: Member, password: string) {
  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Change password' }).click();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password').fill(password);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Connected', { exact: true })).toHaveCount(0);
}

/** Somebody opens an invitation in another tab of the same browser. */
async function joinInAnotherTab({ context }: Member, url: string, link: string) {
  const other = await context.newPage();
  await other.goto(`${url}/setup#${codeIn(link)}`);
  await other.getByLabel('Password', { exact: true }).fill(TOM);
  await other.getByRole('button', { name: 'Set password' }).click();
  await expect(other.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  return other;
}

const sessionCookie = async ({ context }: Member, { url }: Dashboard) => (await context.cookies(url)).find(({ name }) => name === `swm-${new URL(url).port}`)?.value;
const sessionsIn = (dashboard: Dashboard) => inDatabase(dashboard, (db) => db.prepare('SELECT COUNT(*) AS count FROM session').get()!.count);

test('a new password keeps its own page signed in when the live updates end before the answer comes', async ({ dashboard, browser }) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const { page } = admin;
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  await startPasswordChange(admin, 'a better password of priya');
  // Long enough to ask who is signed in, with the cookie of the session that has ended
  await page.waitForTimeout(500);
  slow.release();
  await expect(page.getByText('Password changed')).toBeVisible();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
  slow.close();
});

test('signing out counts for a password change that is under way', async ({ dashboard, browser }, testInfo) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const { page } = admin;
  const signInPage = page.getByRole('heading', { name: 'Sign in' });
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  await startPasswordChange(admin, 'a better password of priya');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(signInPage).toBeVisible();
  expect(await sessionCookie(admin, dashboard)).toBeUndefined();
  slow.release();
  // Long enough for the late answer, and to ask who is signed in
  await page.waitForTimeout(500);
  expect(await sessionCookie(admin, dashboard)).toBeUndefined();
  await expect(signInPage).toBeVisible();
  await expect(page.getByText(UNSURE)).toHaveCount(0);
  await page.reload();
  await expect(signInPage).toBeVisible();
  expect((await as(admin, dashboard, 'GET', '/api/auth/session')).status).toBe(401);
  expect(sessionsIn(dashboard)).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('signed-out.png') });
  await signInOn(page, 'priya', 'a better password of priya');
  await expect(page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
  slow.close();
});

test('a password change and a sign-out at the same moment end signed out', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  await createFirstAdmin(browser, dashboard);
  inDatabase(dashboard, (db) => db.exec('DELETE FROM session'));
  let current = PASSWORD;
  const rounds: object[] = [];
  for (const delay of [-20, 0, 5, 20, 50, 100, 150, 200, 300, 500]) {
    const headers = { origin: dashboard.url, cookie: cookieOf(await signIn(dashboard, current, {}, 'priya')) };
    const after = (wait: number, path: string, body?: object) => new Promise((resolve) => setTimeout(resolve, wait)).then(() => call(dashboard.url, 'POST', path, headers, body));
    const password = `the password of round ${rounds.length}`;
    const [changed, left] = await Promise.all([after(Math.max(0, -delay), '/api/auth/password', { current, password }), after(Math.max(0, delay), '/api/auth/sign-out')]);
    rounds.push({ delay, changed: changed.status, left: left.status, sessions: sessionsIn(dashboard) });
    expect([200, 401]).toContain(changed.status);
    if (changed.status === 200) current = password;
  }
  await writeFile(testInfo.outputPath('rounds.json'), JSON.stringify(rounds, null, 1));
  expect(rounds).toEqual(rounds.map((round) => ({ ...round, left: 200, sessions: 0 })));
  expect((await signIn(dashboard, current, {}, 'priya')).status).toBe(200);
});

test('auth.db keeps what follows a password change, without anything that signs somebody in', async ({ dashboard, browser }, testInfo) => {
  const admin = await createFirstAdmin(browser, dashboard);
  const tablesIn = () => inDatabase(dashboard, (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name));
  const versionIn = () => inDatabase(dashboard, (db) => db.prepare('PRAGMA user_version').get()!.user_version);
  const version = versionIn();
  // As 2027.1.0 leaves it
  await dashboard.stop();
  inDatabase(dashboard, (db) => db.exec('DROP TABLE renewed'));
  await dashboard.start();
  const headers = await admin.headers();
  const changed = await call(dashboard.url, 'POST', '/api/auth/password', headers, { current: PASSWORD, password: 'a better password of priya' });
  expect(changed.status, changed.body).toBe(200);
  const rows = inDatabase(dashboard, (db) => db.prepare('SELECT * FROM renewed').all());
  await writeFile(testInfo.outputPath('renewed.json'), JSON.stringify({ version, tables: tablesIn(), rows }, null, 1));
  await dashboard.stop();
  await dashboard.start();
  expect(inDatabase(dashboard, (db) => db.prepare('SELECT * FROM renewed').all())).toEqual(rows);
  expect((await call(dashboard.url, 'GET', '/api/auth/session', { ...headers, cookie: cookieOf(changed) })).status).toBe(200);
  // 2027.1.0 refuses a file with a higher version
  expect(versionIn()).toBe(version);
  const tokens = [headers.cookie!, cookieOf(changed)].map((cookie) => decodeURIComponent(/swm-\d+=([^;]+)/.exec(cookie)![1]!).split('.')[0]!);
  for (const token of tokens) expect(JSON.stringify(rows)).not.toContain(token);
  // Ten minutes later, the next change forgets them
  inDatabase(dashboard, (db) => db.exec('UPDATE renewed SET until = 0'));
  const again = await call(dashboard.url, 'POST', '/api/auth/password', { ...headers, cookie: cookieOf(changed) }, { current: 'a better password of priya', password: PASSWORD });
  expect(again.status, again.body).toBe(200);
  expect(inDatabase(dashboard, (db) => db.prepare('SELECT MIN(until) AS until, COUNT(*) AS count FROM renewed').get())).toMatchObject({ until: expect.any(Number), count: 2 });
});

test.describe('a new token is only there for the person who made it', () => {
  const start = async (browser: Browser, dashboard: Dashboard, held: string) => {
    const admin = await createFirstAdmin(browser, dashboard);
    await dashboard.addProject('shop', await admin.headers());
    const link = await invite(admin, 'Tom Berg', 'tom', 'Reviewer');
    return { admin, page: admin.page, link, slow: await openSlowly(admin, dashboard, held), token: admin.page.getByText(/swm_[\w-]{43}/).first() };
  };
  const makeToken = async (page: Page, url: string) => {
    await page.goto(`${url}/settings/tokens`);
    await page.getByRole('button', { name: 'New token' }).click();
    await page.getByLabel('Name of the agent').fill('laptop');
    await page.getByLabel('Your dashboard password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create token' }).click();
  };
  const expectTom = async (page: Page) => {
    await expect(page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Access tokens' })).toBeVisible();
  };

  test('when somebody else signs in, in another tab', async ({ dashboard, browser }, testInfo) => {
    const { admin, page, link, slow, token } = await start(browser, dashboard, 'POST /api/auth/tokens');
    await makeToken(page, dashboard.url);
    await expect(token).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('priya.png') });
    await joinInAnotherTab(admin, dashboard.url, link);
    await expectTom(page);
    await expect(token).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('tom.png') });
    slow.close();
  });

  test('when its answer comes after somebody else has signed in', async ({ dashboard, browser }) => {
    const { admin, page, link, slow, token } = await start(browser, dashboard, 'POST /api/auth/tokens');
    await makeToken(page, slow.url);
    await expect.poll(() => inDatabase(dashboard, (db) => db.prepare('SELECT COUNT(*) AS count FROM token').get()!.count)).toBe(1);
    await joinInAnotherTab(admin, slow.url, link);
    await expectTom(page);
    const answer = page.waitForResponse((response) => response.url().endsWith('/api/auth/tokens') && response.request().method() === 'POST');
    slow.release();
    await (await answer).finished();
    await page.waitForTimeout(300);
    await expect(token).toHaveCount(0);
    slow.close();
  });

  test('when somebody else signs in while the live updates are away', async ({ dashboard, browser }) => {
    const { admin, page, link, slow, token } = await start(browser, dashboard, 'POST /api/auth/tokens');
    let isAway = false;
    let drop = () => undefined as unknown;
    await page.routeWebSocket(/\/ws\?/, (socket) => {
      if (isAway) return void socket.close();
      socket.connectToServer();
      drop = () => socket.close();
    });
    await makeToken(page, dashboard.url);
    await expect(token).toBeVisible();
    isAway = true;
    await drop();
    await joinInAnotherTab(admin, dashboard.url, link);
    isAway = false;
    await expectTom(page);
    await expect(token).toHaveCount(0);
    slow.close();
  });

  test('when there is no project', async ({ dashboard, browser }) => {
    const { admin, page, link, slow, token } = await start(browser, dashboard, 'POST /api/auth/tokens');
    const projects = JSON.parse((await as(admin, dashboard, 'GET', '/api/projects/list')).body) as { projectId: string }[];
    for (const { projectId } of projects) await as(admin, dashboard, 'DELETE', `/api/projects/${projectId}`);
    await page.goto(`${dashboard.url}/connect`);
    await page.getByLabel('Your dashboard password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create token' }).click();
    await expect(token).toBeVisible();
    // Another tab of the same person changes nothing
    const other = await admin.context.newPage();
    await other.goto(dashboard.url);
    await expect(other.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page.waitForTimeout(300);
    await expect(token).toBeVisible();
    await other.goto(`${dashboard.url}/setup#${codeIn(link)}`);
    await other.getByLabel('Password', { exact: true }).fill(TOM);
    await other.getByRole('button', { name: 'Set password' }).click();
    await expect(other.getByRole('heading', { name: 'Set your password' })).toHaveCount(0);
    await expect(token).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create token' })).toBeVisible();
    slow.close();
  });

  test('when a new password gets no answer', async ({ dashboard, browser }) => {
    const { admin, page, link, slow, token } = await start(browser, dashboard, 'POST /api/auth/password');
    await makeToken(page, slow.url);
    await expect(token).toBeVisible();
    await startPasswordChange(admin, 'a better password of priya');
    await joinInAnotherTab(admin, slow.url, link);
    await expectTom(page);
    await expect(token).toHaveCount(0);
    slow.close();
  });
});

test('a session that ends elsewhere is over on its page too, when a new password gets no answer', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  await startPasswordChange(admin, 'a better password of priya');
  const since = Date.now();
  inDatabase(dashboard, (db) => db.exec('DELETE FROM session'));
  await expect(admin.page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 40_000 });
  await expect(admin.page.getByText(UNSURE)).toBeVisible();
  await writeFile(testInfo.outputPath('waited.txt'), `${Date.now() - since} ms`);
  slow.close();
});

for (const where of ['another tab', 'the same tab']) test(`whoever signs in during a password change stays signed in: ${where}`, async ({ dashboard, browser }) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const link = await invite(admin, 'Tom Berg', 'tom', 'Reviewer');
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  const { page } = admin;
  await startPasswordChange(admin, 'a better password of priya');
  if (where === 'another tab') await joinInAnotherTab(admin, slow.url, link);
  else {
    await accept(browser, dashboard, link, TOM);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await signInOn(page, 'tom', TOM);
  }
  await expect(page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  const ofTom = await sessionCookie(admin, dashboard);
  slow.release();
  // Long enough for the late answer
  await page.waitForTimeout(500);
  expect(await sessionCookie(admin, dashboard)).toBe(ofTom);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  slow.close();
});

test('whoever signs in again in another tab during the own password change stays signed in', async ({ dashboard, browser }) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const { page } = admin;
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  await startPasswordChange(admin, 'a better password of priya');
  const other = await admin.context.newPage();
  await other.goto(slow.url);
  await signInOn(other, 'priya', 'a better password of priya');
  const menu = 'Priya Shah, Admin. Account menu';
  await expect(other.getByRole('button', { name: menu })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(UNSURE);
  const cookie = await sessionCookie(admin, dashboard);
  slow.release();
  await page.waitForTimeout(500);
  expect(await sessionCookie(admin, dashboard)).toBe(cookie);
  for (const tab of [page, other]) {
    await tab.reload();
    await expect(tab.getByRole('button', { name: menu })).toBeVisible();
  }
  slow.close();
});

test('whoever signs in stays signed in when two password changes still have no answer', async ({ dashboard, browser }) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const link = await invite(admin, 'Tom Berg', 'tom', 'Reviewer');
  const { page } = admin;
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  await page.goto(`${slow.url}/settings/login`);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await startPasswordChange(admin, 'a better password of priya');
  await page.getByRole('button', { name: 'Cancel' }).click();
  // Another one from another place, before the first is answered. It never gets to the dashboard
  await page.route('**/api/auth/password', () => undefined);
  await page.locator('#main').getByRole('button', { name: 'Change password' }).click();
  const second = page.waitForRequest('**/api/auth/password');
  await page.getByLabel('Current password').fill('a better password of priya');
  await page.getByLabel('New password').fill('the third password of priya');
  await page.keyboard.press('Enter');
  await second;
  await joinInAnotherTab(admin, slow.url, link);
  await expect(page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  const ofTom = await sessionCookie(admin, dashboard);
  slow.release();
  await page.waitForTimeout(500);
  expect(await sessionCookie(admin, dashboard)).toBe(ofTom);
  slow.close();
});

test('a proxy that lost the answer to a new password does not make it look refused', async ({ dashboard, browser }) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const { page } = admin;
  await page.goto('/');
  await page.route('**/api/auth/password', async (route) => {
    expect((await as(admin, dashboard, 'POST', '/api/auth/password', route.request().postDataJSON())).status).toBe(200);
    await route.fulfill({ status: 502, body: '<h1>Bad Gateway</h1>' });
  });
  await startPasswordChange(admin, 'a better password of priya');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(UNSURE)).toBeVisible();
  await signInOn(page, 'priya', 'a better password of priya');
  await expect(page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
});

test('a new password without an answer says that it may count already, until somebody signs in', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const { page } = admin;
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  const shot = (name: string) => shoot(page, (file) => testInfo.outputPath(file), name);
  await startPasswordChange(admin, 'a better password of priya');
  dashboard.signal('SIGKILL');
  await expect(page.getByText(UNSURE)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Check that the dashboard is running');
  await shot('1-stopped');
  await dashboard.stop();
  await dashboard.start();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(UNSURE)).toBeVisible();
  await shot('2-sign-in');
  await signInOn(page, 'priya', 'a better password of priya');
  const menu = page.getByRole('button', { name: /Account menu/ });
  await expect(menu).toBeVisible();

  // The page does not know that the request never got there
  await dashboard.stop();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Change password' }).click();
  await page.getByLabel('Current password').fill('a better password of priya');
  await page.getByLabel('New password').fill('the third password of priya');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(UNSURE);
  await page.screenshot({ path: testInfo.outputPath('3-dialog.png') });
  await dashboard.start();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(UNSURE)).toHaveCount(0);
  slow.close();
});

test('another tab of the same person stays signed in after a new password', async ({ dashboard, browser }) => {
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const { page } = admin;
  const slow = await openSlowly(admin, dashboard, 'POST /api/auth/password');
  const other = await admin.context.newPage();
  await other.goto(`${slow.url}/specs`);
  await expect(other.getByText('Connected', { exact: true })).toBeVisible();
  await startPasswordChange(admin, 'a better password of priya');
  // It asks with the cookie of the session that has ended
  await expect(other.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  slow.release();
  await expect(page.getByText('Password changed')).toBeVisible();
  await expect(other.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
  slow.close();
});

test('between a password and accounts, nobody gets in who should not', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  const transcript: string[] = [];
  const restart = async (mode: string) => {
    await dashboard.stop();
    await dashboard.start(['--auth', mode]);
    transcript.push(`--auth ${mode}\n${dashboard.log}`);
  };
  const status = async (headers: Record<string, string>) => (await call(dashboard.url, 'GET', '/api/auth/session', { origin: dashboard.url, ...headers })).status;
  const mcp = async (token: string) => (await call(dashboard.url, 'POST', '/mcp', { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).status;

  // Password to accounts: the one person chooses a name, and the agents go on
  await restart('password');
  const before = { cookie: await setPassword(dashboard), origin: dashboard.url };
  await dashboard.addProject('shop', before);
  const { token } = JSON.parse((await call(dashboard.url, 'POST', '/api/auth/tokens', before, { name: 'agent', password: PASSWORD })).body) as { token: string };
  await restart('accounts');
  expect(await status(before)).toBe(401);
  expect((await signIn(dashboard, PASSWORD, {}, 'admin')).status).toBe(401);
  expect(await mcp(token)).toBe(200);
  const admin = await createFirstAdmin(browser, dashboard);
  const tom = await accept(browser, dashboard, await invite(admin, 'Tom Berg', 'tom', 'Admin'), TOM);
  const ofTom = await createToken(tom, dashboard, 'Agent of Tom');
  const open = await invite(admin, 'Lena Novak', 'lena', 'Viewer');
  await admin.page.goto('/settings/login');
  await admin.page.getByText('Go back to one password, or turn the login off').click();
  await expect(admin.page.getByText('--dashboard --auth password')).toBeVisible();
  await expect(admin.page.getByText('It removes all people except one admin')).toBeVisible();
  await admin.page.screenshot({ path: testInfo.outputPath('login-settings.png') });

  // Whoever follows the advice after a damaged file does not lose the people
  await dashboard.stop();
  const settings = join(dashboard.home, 'settings.json');
  const saved = await readFile(settings);
  await rm(settings);
  const refused = dashboard.run(['--dashboard', '--no-open', '--port', new URL(dashboard.url).port]);
  expect(refused).toMatchObject({ code: REFUSED, text: expect.stringContaining('start once with --auth accounts') });
  await writeFile(settings, saved);

  // The command works on the dashboard that runs, whatever the variable in this terminal says
  await dashboard.start();
  expect(dashboard.run(['--auth-link', 'lena'], { SPEC_WORKFLOW_AUTH: 'password' })).toMatchObject({ code: 0, text: expect.stringContaining('set the password of lena') });
  expect(inDatabase(dashboard, (db) => db.prepare('SELECT username FROM user').all())).toHaveLength(3);

  // Off and on again keeps the people, but not their sessions. The page does not remove them either.
  await dashboard.stop();
  // A variable that was left over, such as in the .env file of Docker, does not remove anybody
  for (const saved of ['accounts', 'off']) {
    await dashboard.start(['--auth', saved]);
    await dashboard.stop();
    const left = dashboard.run(['--dashboard', '--no-open', '--port', new URL(dashboard.url).port], { SPEC_WORKFLOW_AUTH: 'password' });
    expect(left).toMatchObject({ code: REFUSED, text: expect.stringContaining('this dashboard has accounts for several people') });
  }
  expect(inDatabase(dashboard, (db) => db.prepare('SELECT username FROM user').all())).toHaveLength(3);
  await dashboard.start(['--auth', 'off']);
  await dashboard.stop();
  await dashboard.start([]);
  const page = await browser.newPage({ baseURL: dashboard.url });
  await page.goto('/settings/login');
  await page.getByRole('radio', { name: /^Password/ }).check();
  await page.getByRole('button', { name: 'Turn on the password' }).click();
  await expect(page.getByRole('alert')).toContainText('This dashboard has accounts for several people.');
  await page.close();
  await restart('accounts');
  expect(await status(await admin.headers())).toBe(401);
  expect((await signIn(dashboard, TOM, {}, 'tom')).status).toBe(200);
  expect(await mcp(ofTom)).toBe(200);
  expect((await call(dashboard.url, 'POST', '/api/auth/link/person', { origin: dashboard.url }, { code: open.split('#')[1] })).status).toBe(410);

  // Accounts to password, also with a stop in between: one admin stays, and nothing of the others
  const cookie = ((await signIn(dashboard, TOM, {}, 'tom')).headers['set-cookie'] as string[]).map((part) => part.split(';')[0]).join('; ');
  await restart('off');
  await restart('password');
  expect(dashboard.log).toContain('the one of Priya Shah. 2 other people were removed');
  expect(dashboard.log).not.toContain('/setup#');
  expect(await status({ cookie })).toBe(401);
  expect([await mcp(token), await mcp(ofTom)]).toEqual([401, 401]);
  expect((await signIn(dashboard, TOM)).status).toBe(401);
  expect((await signIn(dashboard, PASSWORD)).status).toBe(200);
  expect(dashboard.run(['--auth-link', 'priya'])).toMatchObject({ code: 1, text: expect.stringContaining('There is only one person') });

  // And back: Priya still has a name and a password, and nobody else returns
  await restart('accounts');
  expect(dashboard.log).not.toContain('/setup#');
  expect((await signIn(dashboard, TOM, {}, 'tom')).status).toBe(401);
  expect((await signIn(dashboard, PASSWORD, {}, 'priya')).status).toBe(200);
  expect(inDatabase(dashboard, (db) => db.prepare('SELECT username FROM user').all())).toHaveLength(1);
  await writeFile(testInfo.outputPath('transcript.txt'), transcript.join('\n'));
});

test.describe('a login from before there were accounts', () => {
  test.use({ args: ['--auth', 'password'], allowErrors: [/401/] });

  test('goes on with its password, and can still be turned off and on', async ({ dashboard, page }) => {
    const headers = { cookie: await setPassword(dashboard), origin: dashboard.url };
    await dashboard.addProject('shop', headers);
    await dashboard.stop();
    // The database as the first version of the login made it
    const makeOld = () => makeOlder(dashboard, 1);
    makeOld();
    dashboard.env.SPEC_WORKFLOW_AUTH = 'password';
    await dashboard.start([]);
    expect((await call(dashboard.url, 'GET', '/api/auth/session', headers)).status).toBe(200);
    expect((await signIn(dashboard, PASSWORD)).status).toBe(200);
    delete dashboard.env.SPEC_WORKFLOW_AUTH;

    await dashboard.stop();
    makeOld();
    await dashboard.start(['--auth', 'off']);
    await dashboard.stop();
    await dashboard.start([]);
    await page.goto('/settings/login');
    await page.getByRole('radio', { name: /^Password/ }).check();
    await page.getByRole('button', { name: 'Turn on the password' }).click();
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  });
});

test('the history keeps who decided when an agent deletes or changes the review', async ({ dashboard, browser }, testInfo) => {
  test.slow();
  const admin = await createFirstAdmin(browser, dashboard);
  await dashboard.addProject('shop', await admin.headers());
  const tom = await accept(browser, dashboard, await invite(admin, 'Tom Berg', 'tom', 'Reviewer'), TOM);
  const shop = join(dashboard.root, 'shop');
  const agent = await connect(dashboard.url, await createToken(tom, dashboard, 'Claude Code on my laptop'));
  const approvals = async (args: Record<string, string>) => {
    const { content, isError } = await agent.callTool({ name: 'approvals', arguments: { projectPath: shop, ...args } });
    expect(isError, JSON.stringify(content)).toBeFalsy();
    return (JSON.parse((content as { text: string }[])[0]!.text) as { data: { approvalId: string } }).data;
  };
  const about = { filePath: '.spec-workflow/specs/saved-addresses/requirements.md', type: 'document', category: 'spec', categoryName: 'saved-addresses' };
  const askFor = (title: string) => approvals({ action: 'request', title, ...about });
  const file = (id: string) => dashboard.path('shop', 'approvals', 'saved-addresses', `${id}.json`);
  const change = async (id: string, next: Record<string, unknown>) => writeFile(file(id), JSON.stringify({ ...JSON.parse(await readFile(file(id), 'utf8')), ...next }));
  const decide = async (id: string, button: 'Approve' | 'Reject') => {
    await tom.page.goto(`/reviews/${id}`);
    await expect(tom.page.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await tom.page.getByRole('button', { name: button }).click();
    if (button === 'Reject') {
      await tom.page.getByRole('dialog').getByLabel('Reason').fill('Not like this');
      await tom.page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
    }
    await expect.poll(async () => JSON.parse(await readFile(file(id), 'utf8')).status).not.toBe('pending');
  };

  // Used as intended: approved, then deleted by the agent
  const { approvalId: used } = await askFor('Used and deleted');
  await decide(used, 'Approve');
  await approvals({ action: 'delete', approvalId: used });
  // An agent turns a rejection into an approval
  const { approvalId: forged } = await askFor('Rejected, then changed');
  await decide(forged, 'Reject');
  await change(forged, { status: 'approved' });
  // Or keeps the decision, but for something else
  const { approvalId: moved } = await askFor('Small change');
  await decide(moved, 'Approve');
  await change(moved, { title: 'Delete everything' });
  const { approvalId: other } = await askFor('One version');
  await decide(other, 'Approve');
  await change(other, { documentVersion: 'another' });
  // Or decides by itself
  const { approvalId: alone } = await askFor('Nobody looked');
  await change(alone, { status: 'approved', respondedAt: new Date().toISOString() });
  // Files can come from anybody, also without a category
  const { approvalId: bare } = await askFor('No category');
  await change(bare, { category: undefined });
  await decide(bare, 'Approve');
  expect(inDatabase(dashboard, (db) => db.prepare("SELECT person, category FROM review WHERE title = 'No category' AND action = 'approved'").all())).toEqual([{ person: 'Tom Berg', category: null }]);
  // The extension writes the same files with the same code, without the dashboard
  const { approvalId: extension } = await askFor('Decided in VS Code');
  await new ApprovalStorage(shop).updateApproval(extension, 'approved', 'Approved');
  // An agent over stdio has no token, so nobody knows whose it is
  const stdio = new Client({ name: 'e2e', version: '1.0.0' });
  await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [join(DIST, 'cli.js'), shop], env: { ...process.env, SPEC_WORKFLOW_HOME: dashboard.home } as Record<string, string>, stderr: 'ignore' }));
  await stdio.callTool({ name: 'approvals', arguments: { action: 'request', title: 'Asked over stdio', ...about } });
  await stdio.close();

  // Undone in the list
  await admin.page.goto('/reviews');
  await admin.page.getByRole('checkbox', { name: 'Select Gift cards design' }).check();
  await admin.page.getByRole('button', { name: 'Approve' }).click();
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await admin.page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'gift-cards')).status).toBe('pending');

  await admin.page.goto('/specs/saved-addresses/history');
  const row = (event: string, subject: string) => admin.page.getByRole('row').filter({ hasText: subject }).filter({ has: admin.page.getByText(event, { exact: true }) });
  const unknown = 'Decided outside the dashboard, or before accounts were on';
  const whoIs = async (event: string, subject: string) => {
    await expect(row(event, subject).first()).toBeVisible();
    const cells = (await row(event, subject).all()).map((found) => found.getByRole('cell').nth(3).innerText());
    return (await Promise.all(cells)).map((text) => text.replaceAll(/\s*\n\s*/g, ' | ')).sort();
  };
  const notKnown = `Not known | ${unknown}`;
  const table = {
    used: [await whoIs('Review requested', 'Used and deleted'), await whoIs('Approved', 'Used and deleted')],
    forged: [await whoIs('Rejected', 'Rejected, then changed'), await whoIs('Approved', 'Rejected, then changed')],
    moved: [await whoIs('Approved', 'Small change'), await whoIs('Approved', 'Delete everything')],
    other: await whoIs('Approved', 'One version'),
    alone: await whoIs('Approved', 'Nobody looked'),
    extension: await whoIs('Approved', 'Decided in VS Code'),
    stdio: await whoIs('Review requested', 'Asked over stdio'),
  };
  await writeFile(testInfo.outputPath('who.json'), JSON.stringify(table, null, 1));
  await admin.page.screenshot({ path: testInfo.outputPath('history.png') });
  expect(table).toEqual({
    used: [['Agent of Tom Berg | Claude Code on my laptop'], ['Tom Berg']],
    forged: [['Tom Berg'], [notKnown]],
    moved: [['Tom Berg'], [notKnown]],
    other: [notKnown, 'Tom Berg'],
    alone: [notKnown],
    extension: [notKnown],
    stdio: ['Not known | Asked by an agent without a token, or before accounts were on'],
  });
  await admin.page.goto('/specs/gift-cards/history');
  expect([await whoIs('Approved', 'Gift cards design'), await whoIs('Decision undone', 'Gift cards design')]).toEqual([['Priya Shah'], ['Priya Shah']]);
  await admin.page.setViewportSize({ width: 390, height: 844 });
  await expect(admin.page.getByText('Priya Shah').filter({ visible: true }).first()).toBeVisible();
  await admin.page.screenshot({ path: testInfo.outputPath('history-phone.png') });

  // The name stays after the person has left, and the review that is gone leads to its spec
  await admin.page.setViewportSize({ width: 1440, height: 900 });
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${await idOf(admin, dashboard, 'tom')}`, {})).status).toBe(200);
  await admin.page.goto('/specs/saved-addresses/history');
  expect(await whoIs('Approved', 'Used and deleted')).toEqual(['Tom Berg']);
  await row('Approved', 'Used and deleted').getByRole('link').click();
  await expect(admin.page).toHaveURL(/\/specs\/saved-addresses$/);
  await agent.close();
});

test.describe('with a public name', () => {
  test.use({ env: { SPEC_WORKFLOW_ALLOWED_HOSTS: '.trycloudflare.com,specs.example.com' } });

  test('an invitation has an address that the other person can open', async ({ dashboard, browser }) => {
    const admin = await createFirstAdmin(browser, dashboard);
    await dashboard.addProject('shop', await admin.headers());
    expect(await invite(admin, 'Tom Berg', 'tom', 'Reviewer')).toMatch(/^https:\/\/specs\.example\.com\/setup#[\w-]{43}$/);
    await expect(admin.page.getByRole('heading', { name: /works only on this computer$/ })).toHaveCount(0);
    // One that is made through a tunnel has the address of the tunnel
    const host = 'made-for-this-test.trycloudflare.com';
    const headers = { origin: `https://${host}`, host };
    const session = (await call(dashboard.url, 'POST', '/api/auth/sign-in', headers, { method: 'local', username: 'priya', password: PASSWORD })).headers['set-cookie'] as string[];
    const made = await call(dashboard.url, 'POST', '/api/auth/people', { ...headers, cookie: session.map((part) => part.split(';')[0]).join('; ') }, { name: 'Lena', username: 'lena', role: 'viewer', password: PASSWORD });
    expect((JSON.parse(made.body) as { url: string }).url).toContain(`https://${host}/setup#`);
  });
});
