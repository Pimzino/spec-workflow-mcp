import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { DC1, DC2, Domain, Routes, SERVICE } from './helpers/domain';
import { accept, call, connect, cookieOf, createFirstAdmin, inDatabase, invite, makeOlder, openBrowser, PASSWORD, setPassword, shoot, signIn, test as base, type Member } from './helpers/login';
import { askEverything, type Visitors } from './helpers/routes';
import { expect } from './helpers/test';

const WINDOWS = 'Windows-Passw0rd-1';
const HOUR = 60 * 60 * 1000;

const test = base.extend<{ routes: Routes }, { domain: Domain }>({
  domain: [
    async ({}, use) => {
      const domain = await Domain.open();
      await use(domain);
      await domain.close();
    },
    { scope: 'worker' },
  ],
  args: async ({}, use) => use(['--auth', 'accounts']),
  routes: async ({}, use) => {
    const routes = await Routes.create();
    await use(routes);
    await routes.close();
  },
  env: async ({ routes }, use) => use(routes.env),
  allowErrors: [/401|403|404|409|410|422|428|429|503/],
});

// The tests change the rules of the whole domain, so they run one after another
test.describe.configure({ mode: 'default' });
// A program of its own, see docs/DEVELOPMENT.md. CI has a job for it.
test.skip(!process.env.AD_TEST_PORT, 'Set AD_TEST_PORT and AD_TEST_CA to a domain controller for tests');
test.skip(process.platform === 'win32', 'The tests move the clock with a signal');
test.beforeEach(async ({ domain }) => {
  await domain.empty();
  await domain.setLockRule(10);
  for (const [login, name] of [['nora', 'Nora Lind'], ['tberg', 'Tom Berg'], ['lena', 'Lena Novak'], ['eve', 'Eve Stone']] as const) await domain.addPerson(login, name, WINDOWS);
  await domain.addGroup('Spec Admins', ['nora'], 'local');
  await domain.addGroup('Product Team', ['tberg']);
  // Lena is in a group inside a group
  await domain.addGroup('Engineering', ['lena', 'tberg']);
  await domain.addGroup('Developers', ['Engineering']);
  await domain.addGroup('Canteen', ['eve']);
});

const ROLES = [['Spec Admins', 'admin'], ['Product Team', 'reviewer'], ['Developers', 'viewer']] as const;
const as = async (member: Member, dashboard: Dashboard, method: string, path: string, body?: unknown) => call(dashboard.url, method, path, await member.headers(), body);

async function openAdmin(browser: Browser, dashboard: Dashboard): Promise<Member & { projectId: string }> {
  const admin = await createFirstAdmin(browser, dashboard);
  return { ...admin, projectId: await dashboard.addProject('shop', await admin.headers()) };
}

const toFile = async (path: string) => (await readFile(path)).toString('base64');
const testConnection = (admin: Member, dashboard: Dashboard, change: object = {}) => as(admin, dashboard, 'POST', '/api/auth/ad/settings/test', { servers: [DC1], account: SERVICE.account, secret: SERVICE.password, password: PASSWORD, ...change });

/** The set-up without the page, for tests about something else. */
async function setUp(admin: Member, dashboard: Dashboard, domain: Domain, { roles = ROLES, servers = [DC1], maxTries = 4 }: { roles?: readonly (readonly [string, string])[]; servers?: string[]; maxTries?: number } = {}): Promise<void> {
  const reply = await testConnection(admin, dashboard, { servers, certificate: await toFile(domain.caFile) });
  const { tested } = JSON.parse(reply.body) as { tested?: string };
  expect(tested, reply.body).toBeTruthy();
  const found = [];
  for (const [name, role] of roles) {
    const [group] = JSON.parse((await as(admin, dashboard, 'POST', '/api/auth/ad/settings/groups', { name, tested })).body) as object[];
    found.push({ ...group, role });
  }
  const saved = await as(admin, dashboard, 'PUT', '/api/auth/ad/settings', { tested, roles: found, maxTries, password: PASSWORD });
  expect(saved.status, saved.body).toBe(200);
}

const fillSignIn = async (page: Page, username: string, password: string) => {
  await page.getByLabel('Windows username').fill(username);
  await page.getByLabel('Windows password').fill(password);
  await page.keyboard.press('Enter');
};

/** Somebody at the sign-in page, in a browser that nobody has used before. */
async function enter(browser: Browser, dashboard: Dashboard, username: string, password = WINDOWS): Promise<Member> {
  const member = await openBrowser(browser, dashboard, password);
  await member.page.goto('/');
  await fillSignIn(member.page, username, password);
  await expect(accountMenu(member.page).or(member.page.getByRole('alert'))).toBeVisible();
  return member;
}

const signInWith = (dashboard: Dashboard, username: string, password: string, headers: Record<string, string> = {}) => call(dashboard.url, 'POST', '/api/auth/sign-in', { origin: dashboard.url, ...headers }, { method: 'ad', username, password });
const accountMenu = (page: Page) => page.getByRole('button', { name: /Account menu/ });
const sessionOf = async (member: Member, dashboard: Dashboard) => {
  const reply = await as(member, dashboard, 'GET', '/api/auth/session');
  return reply.status === 200 ? (JSON.parse(reply.body) as { role: string; method: string; username: string; id: string; name: string }) : reply.status;
};
const people = async (admin: Member, dashboard: Dashboard) => JSON.parse((await as(admin, dashboard, 'GET', '/api/auth/people')).body) as { id: string; name: string; username: string; role: string; method: string; isOld: boolean }[];
const idOf = async (admin: Member, dashboard: Dashboard, username: string) => (await people(admin, dashboard)).find((person) => person.username === username)!.id;
/** 11 minutes each. The dashboard then looks within 10 seconds whether it has to ask the domain again. */
const skip = async (dashboard: Dashboard, times: number) => {
  for (let i = 0; i < times; i++) {
    dashboard.signal('SIGUSR2');
    // Two signals at once are one
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};
const checked = { timeout: 25_000 };

async function createToken({ page }: Member, name: string): Promise<string> {
  await page.goto('/settings/tokens');
  await page.getByRole('button', { name: 'New token' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name of the agent').fill(name);
  await expect(dialog.getByRole('button', { name: 'Create token' })).toBeDisabled();
  await dialog.getByLabel('Your Windows password').fill(WINDOWS);
  await dialog.getByRole('button', { name: 'Create token' }).click();
  await expect(page.getByRole('heading', { name: `Token for “${name}”` })).toBeFocused();
  return (await page.getByText(/^swm_[\w-]{43}$/).innerText()).trim();
}
const ask = async (dashboard: Dashboard, token: string) => {
  const { status, body } = await call(dashboard.url, 'POST', '/mcp', { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  return status === 200 ? 'works' : `${status} ${body}`;
};

/** No password is in any file or message of the dashboard, except the one of the service account in the protected database. */
async function checkSecrets(dashboard: Dashboard, more: string[] = []): Promise<void> {
  const audit = await readFile(join(dashboard.home, 'audit.log'), 'utf8');
  for (const hidden of [SERVICE.password, WINDOWS, PASSWORD, ...more]) expect(audit + dashboard.log).not.toContain(hidden);
  const database = (await readFile(join(dashboard.home, 'auth.db'))).toString('latin1');
  for (const hidden of [WINDOWS, PASSWORD]) expect(database).not.toContain(hidden);
}

test('an admin sets it up, tries people, and each group gets its role', async ({ dashboard, browser, domain, routes }, testInfo) => {
  test.setTimeout(300_000);
  const out = (name: string) => testInfo.outputPath(name);
  const admin = await openAdmin(browser, dashboard);
  const { page } = admin;
  // A local person with the same name and username as somebody in the domain
  const local = await accept(browser, dashboard, await invite(admin, 'Tom Berg', 'tberg', 'Viewer'), 'the password of tom');

  await page.goto('/settings/login');
  await expect(page.getByRole('listitem').filter({ hasText: 'Active Directory' })).toContainText('Off');
  await shoot(page, out, '01-methods');
  await page.getByRole('link', { name: 'Set up: Active Directory' }).click();
  await expect(page.getByText('Do agents run as the same user as this dashboard?')).toBeVisible();
  await page.getByLabel('Domain controllers').fill(`${DC1}\n${DC2}`);
  await page.getByLabel('Service account', { exact: true }).fill(SERVICE.account);
  await page.getByLabel('Password of the service account').fill(SERVICE.password);
  // Otherwise a stolen session could try the passwords of any account
  await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
  expect((await testConnection(admin, dashboard, { password: undefined })).status).toBe(401);

  // What goes wrong says what to do, and the password goes to nobody who has not shown a good certificate
  const run = async () => {
    await page.getByLabel('Your dashboard password').fill(PASSWORD);
    await page.getByRole('button', { name: /^Test( again)?$/ }).click();
    await expect(page.getByLabel('Your dashboard password')).toHaveValue('');
  };
  const choose = (path: string) => page.locator('input[type=file]').setInputFiles(path);
  await run();
  await expect(page.getByText(`The certificate of ${DC1} is not trusted`)).toBeVisible();
  await expect(page.getByText('It was issued by Corp Test Root CA, which this computer does not know.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next: roles' })).toBeDisabled();
  await shoot(page, out, '02-not-trusted');
  await writeFile(out('no-certificate.txt'), 'This is a text.');
  await choose(out('no-certificate.txt'));
  await run();
  await expect(page.getByText('This file is not a root certificate.')).toBeVisible();
  await choose(domain.caFile);
  await run();
  await expect(page.getByText(`${DC2} does not answer on port 636`)).toBeVisible();
  await routes.toNoCertificate(DC2);
  await run();
  await expect(page.getByText(`${DC2} has no certificate`)).toBeVisible();
  await routes.toDomain(DC2);
  await page.getByLabel('Password of the service account').fill('wrong');
  await run();
  await expect(page.getByText(`${DC1} refuses the service account`)).toBeVisible();
  // One wrong password reaches one server once
  expect(await domain.wrongPasswords('svc-specs')).toEqual({ count: 1, isLocked: false });
  await page.getByLabel('Password of the service account').fill(SERVICE.password);
  await run();
  await expect(page.getByText(`They answer on port 636: ${DC1}, ${DC2}`)).toBeVisible();
  await expect(page.getByText('Domain: corp.example')).toBeVisible();
  await expect(page.getByText('Windows locks an account after this many wrong passwords: 10')).toBeVisible();
  await expect(page.getByText('This dashboard passes on at most 4 per person, then waits 31 minutes.')).toBeVisible();
  await shoot(page, out, '03-tested');
  await page.getByRole('button', { name: 'Next: roles' }).click();
  await expect(page.getByRole('heading', { name: 'Who may sign in' })).toBeFocused();

  const addGroup = async (text: string, name: string, role: string) => {
    await page.getByRole('button', { name: 'Add group' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name of the group').fill(text);
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await page.getByRole('combobox', { name: `Role for ${name}` }).selectOption(role);
  };
  await domain.addGroup('Product Mail', [], 'mail');
  await page.getByRole('button', { name: 'Add group' }).click();
  await page.getByRole('dialog').getByLabel('Name of the group').fill('Product');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Product/ })).toHaveText(['Product Teamcorp.example / Spec Workflow tests']);
  await page.screenshot({ path: out('04-find-group.png') });
  await page.getByRole('dialog').getByLabel('Name of the group').fill('*)(cn=*');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No security group begins with this.')).toBeVisible();
  await page.keyboard.press('Escape');
  await addGroup('spec', 'Spec Admins', 'Admin');
  await addGroup('Product', 'Product Team', 'Reviewer');

  // Without a password, and without signing anybody in
  const tryPerson = async (username: string, text: string) => {
    await page.getByLabel('Windows username').fill(username);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Try a person' })).toContainText(text);
  };
  await tryPerson('tberg', 'Tom Berg gets in as Reviewer, through Product Team.');
  await tryPerson('lena', 'Lena Novak cannot sign in. This person is in none of these groups.');
  await addGroup('Dev', 'Developers', 'Viewer');
  await tryPerson('lena', 'Lena Novak gets in as Viewer, through Developers.');
  await tryPerson('nobody', 'Nobody in this domain has this username.');
  await tryPerson('*', 'Nobody in this domain has this username.');
  await domain.set('eve', { userAccountControl: '514' });
  await tryPerson('eve', 'Eve Stone cannot sign in. The account is disabled in Windows.');
  await domain.set('eve', { userAccountControl: '512' });
  await tryPerson('tberg', 'Tom Berg gets in as Reviewer');
  await shoot(page, out, '05-roles');
  expect((await people(admin, dashboard)).map(({ username }) => username)).toEqual(['priya', 'tberg']);

  await page.getByRole('button', { name: 'Turn on Active Directory' }).click();
  await expect(page.getByText('Enter your password.')).toBeVisible();
  await page.getByLabel('Your dashboard password').fill('not the password');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Wrong password.')).toBeVisible();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Active Directory is on')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Active Directory' })).toContainText('On');
  // The password is in no answer of the server
  const settings = await as(admin, dashboard, 'GET', '/api/auth/ad/settings');
  expect(JSON.parse(settings.body)).toMatchObject({ isOn: true, certificate: { name: 'Corp Test Root CA' }, settings: { servers: [DC1, DC2], account: SERVICE.account, domain: { name: 'corp.example' } } });
  expect(settings.body).not.toContain(SERVICE.password);

  // The sign-in page
  const tom = await openBrowser(browser, dashboard, WINDOWS);
  await tom.page.goto('/specs/gift-cards/requirements');
  await expect(tom.page.getByLabel('Windows username')).toBeFocused();
  await shoot(tom.page, out, '06-sign-in');
  await fillSignIn(tom.page, 'CORP\\tberg', WINDOWS);
  await expect(tom.page.getByRole('alert')).toHaveText('Only the name, such as tberg. No @ or \\.');
  await fillSignIn(tom.page, 'tberg', 'not the password');
  await expect(tom.page.getByRole('alert')).toContainText('Sign-in failed. Check your username and password.');
  // The same one again would only use up a try
  await expect(tom.page.getByLabel('Windows password')).toHaveValue('');
  await shoot(tom.page, out, '07-refused');
  // Small and large letters are the same in Windows
  await fillSignIn(tom.page, 'TBerg', WINDOWS);
  await expect(tom.page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  await expect(tom.page).toHaveURL(/\/specs\/gift-cards\/requirements$/);
  const nora = await enter(browser, dashboard, 'nora');
  await expect(nora.page.getByRole('button', { name: 'Nora Lind, Admin. Account menu' })).toBeVisible();
  const lena = await enter(browser, dashboard, 'lena');
  await expect(lena.page.getByRole('button', { name: 'Lena Novak, Viewer. Account menu' })).toBeVisible();
  const eve = await enter(browser, dashboard, 'eve');
  await expect(eve.page.getByRole('alert')).toContainText('Sign-in failed.');
  expect(await sessionOf(eve, dashboard)).toBe(401);

  // The same name, and still two people with two roles. A password goes only where the person sends it.
  expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer', method: 'ad', username: 'ad:tberg' });
  expect(await sessionOf(local, dashboard)).toMatchObject({ role: 'viewer', method: 'local', username: 'tberg' });
  const before = await domain.wrongPasswords('tberg');
  expect((await signIn(dashboard, WINDOWS, {}, 'tberg')).status).toBe(401);
  expect((await signIn(dashboard, WINDOWS, {}, 'ad:tberg')).status).toBe(401);
  expect(await domain.wrongPasswords('tberg')).toEqual(before);
  expect((await signInWith(dashboard, 'tberg', 'the password of tom')).status).toBe(401);
  await lena.page.getByRole('button', { name: /Account menu/ }).click();
  await expect(lena.page.getByRole('menuitem')).toHaveText(['Sign out']);

  await page.goto('/settings/people');
  for (const [name, way] of [['Nora Lind', 'Active Directory'], ['Lena Novak', 'Active Directory'], ['Priya Shah', 'Password']] as const) await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText(way);
  await expect(page.getByRole('row', { name: /Tom Berg/ })).toHaveCount(2);
  await expect(page.getByText('Eve Stone')).toHaveCount(0);
  await expect(page.getByLabel('Role of Nora Lind')).toHaveCount(0);
  expect((await as(admin, dashboard, 'PUT', `/api/auth/people/${await idOf(admin, dashboard, 'ad:lena')}`, { role: 'admin', password: PASSWORD })).status).toBe(409);
  await shoot(page, out, '08-people');

  // Every route, as people of the domain and with their tokens
  const origin = { origin: dashboard.url };
  const visitors: Visitors = { nobody: { headers: origin } };
  for (const [role, member] of [['admin', nora], ['reviewer', tom], ['viewer', lena]] as const) {
    visitors[role] = { role, headers: await member.headers() };
    if (role !== 'viewer') visitors[`token of ${role}`] = { role, headers: { ...origin, authorization: `Bearer ${await createToken(member, 'agent')}` } };
  }
  const { matrix, wrong } = await askEverything(dashboard.url, visitors, admin.projectId, true);
  await writeFile(out('matrix.json'), JSON.stringify(matrix, null, 1));
  expect(wrong).toEqual([]);
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await tom.page.goto(`/reviews/${id}`);
  await tom.page.getByRole('button', { name: 'Approve' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'order-tracking')).status).toBe('approved');
  expect(inDatabase(dashboard, (db) => db.prepare("SELECT person FROM review WHERE action = 'approved'").all())).toEqual([{ person: 'Tom Berg' }]);

  // A name that is no person could be a password in the wrong field
  await signInWith(dashboard, 'my secret password', 'x');
  await checkSecrets(dashboard, ['my secret password', 'not the password']);
  expect(await readFile(join(dashboard.home, 'audit.log'), 'utf8')).toMatch(/"person":"ad:tberg","action":"POST \/api\/auth\/sign-in"/);
});

test('no password goes to a server that is not the right one', async ({ dashboard, browser, domain, routes }, testInfo) => {
  test.setTimeout(90_000);
  const admin = await openAdmin(browser, dashboard);
  const seen: Record<string, unknown> = {};
  const attempt = async (name: string, ca: string | undefined, expected: Record<string, unknown>) => {
    const { body } = await testConnection(admin, dashboard, ca ? { certificate: await toFile(ca) } : {});
    const answer = JSON.parse(body) as Record<string, unknown>;
    seen[name] = answer;
    expect(answer, name).toMatchObject(expected);
  };
  await attempt('nobody knows who issued it', undefined, { problem: 'untrusted', issuer: 'Corp Test Root CA' });
  await attempt('another company issued it', await routes.toOther(DC2), { problem: 'untrusted' });
  await attempt('for another name', await routes.toOther(DC1, 'dc9.corp.example'), { problem: 'wrong-name' });
  const old = await routes.toOther(DC1, DC1, 0);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  await attempt('expired', old, { problem: 'expired' });
  expect(routes.received).toBe('');
  await attempt('another kind of directory', await routes.toOther(DC1), { problem: 'not-ad', server: DC1 });
  // It was asked what it is, and nothing more
  expect(routes.received).toContain('supportedCapabilities');
  expect(routes.received).not.toContain(SERVICE.password);
  expect(routes.received).not.toContain(SERVICE.account);

  // Not even with the switch of Node.js that turns this check off
  dashboard.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  await dashboard.stop();
  await dashboard.start();
  await routes.toOther(DC1);
  await attempt('with NODE_TLS_REJECT_UNAUTHORIZED=0', undefined, { problem: 'untrusted' });
  for (const servers of [['192.168.1.5'], ['dc1'], ['dc1.corp.example:389'], ['ldap://dc1.corp.example'], []]) expect((await testConnection(admin, dashboard, { servers })).status, servers[0]).toBe(400);
  for (const account of ['svc-specs', 'CORP\\svc-specs', 'PLAIN']) expect((await testConnection(admin, dashboard, { account })).status, account).toBe(400);
  await writeFile(testInfo.outputPath('servers.json'), JSON.stringify(seen, null, 1));
  await checkSecrets(dashboard);

  // Nobody can use the dashboard to guess the password of the service account
  await domain.setPassword('svc-specs', SERVICE.password);
  await routes.toDomain(DC1);
  const ca = { certificate: await toFile(domain.caFile) };
  const guesses = [];
  // One account has many names, and a right one in between clears nothing
  for (const [account, secret] of [['svc-specs@corp.example', 'one'], ['svc-specs@corp.example', SERVICE.password], ['SVC-specs@CORP', 'two'], ['svc-specs@CORP.example', 'three'], ['svc-specs@corp.example', SERVICE.password]]) guesses.push((await testConnection(admin, dashboard, { ...ca, account, secret })).status);
  expect(guesses).toEqual([200, 200, 200, 429, 429]);
  expect((await domain.wrongPasswords('svc-specs')).count).toBeLessThanOrEqual(2);
});

test('nobody learns why somebody does not get in, and only the right password says that it has expired', async ({ dashboard, browser, domain }, testInfo) => {
  test.setTimeout(150_000);
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const team = ['Product Team'];
  for (const login of ['off', 'old', 'locked', 'change', 'prime', 'müller', 'twin']) await domain.addPerson(login, login, WINDOWS, login === 'prime' ? ['Spec Admins'] : team);
  await domain.addPerson("o'(x) y", 'Odd', WINDOWS, team, 'Berg, "Tom" <x> #1 \\ +');
  await domain.addPerson('twin2', 'twin', 'Another-Passw0rd-2', ['Developers']);
  await domain.set('off', { userAccountControl: '514' });
  await domain.expire('old', new Date(Date.now() - 60_000));
  await domain.set('change', { pwdLastSet: '0' });
  await domain.typeWrongPassword('locked', 10);
  expect(await domain.wrongPasswords('locked')).toMatchObject({ isLocked: true });
  // The group that AD keeps apart from the others
  await domain.addGroup('Board', ['prime']);
  await domain.setPrimaryGroup('prime', 'Board');

  const table: Record<string, { status: number; body: string; ms: number }> = {};
  const attempt = async (what: string, username: string, password: string) => {
    const began = Date.now();
    const { status, body } = await signInWith(dashboard, username, password);
    table[what] = { status, body, ms: Date.now() - began };
  };
  await attempt('wrong password', 'tberg', 'wrong');
  await attempt('unknown name', 'nobody', WINDOWS);
  await attempt('no group', 'eve', WINDOWS);
  await attempt('disabled', 'off', WINDOWS);
  await attempt('account expired', 'old', WINDOWS);
  await attempt('locked', 'locked', WINDOWS);
  await attempt('has to change it, wrong password', 'change', 'wrong');
  await attempt('everybody', '*', WINDOWS);
  await attempt('filter: always true', 'tberg)(objectClass=*', WINDOWS);
  await attempt('filter: another name', 'x)(|(sAMAccountName=nora', WINDOWS);
  await attempt('more after a zero byte', 'tberg', `${WINDOWS}\0anything`);
  await attempt('only a zero byte', 'lena', '\0');
  const refusals = { ...table };
  await attempt('has to change it, right password', 'change', WINDOWS);
  await attempt('empty password', 'lena', '');
  await attempt('with the domain', 'tberg@corp.example', WINDOWS);
  await writeFile(testInfo.outputPath('answers.json'), JSON.stringify(table, null, 1));
  expect(new Set(Object.values(refusals).map(({ status, body }) => `${status} ${body}`))).toEqual(new Set(['401 {"error":"Wrong username or password, or no access."}']));
  const times = Object.values(refusals).map(({ ms }) => ms);
  expect(Math.min(...times)).toBeGreaterThanOrEqual(1_490);
  expect(Math.max(...times) - Math.min(...times)).toBeLessThan(400);
  expect(table['has to change it, right password']).toMatchObject({ status: 428 });
  expect(table['empty password']).toMatchObject({ status: 400 });
  expect(table['with the domain']).toMatchObject({ status: 400 });
  // No password was sent for people without access, nor the one that is empty or has a zero byte
  for (const login of ['eve', 'off', 'old', 'lena']) expect(await domain.wrongPasswords(login)).toEqual({ count: 0, isLocked: false });

  // Names that need care, and two people with the same name
  for (const [username, role] of [["o'(x) y", 'reviewer'], ['müller', 'reviewer'], ['twin', 'reviewer']] as const) expect(await sessionOf(await enter(browser, dashboard, username), dashboard), username).toMatchObject({ role, method: 'ad' });
  const twin2 = await enter(browser, dashboard, 'twin2', 'Another-Passw0rd-2');
  expect(await sessionOf(twin2, dashboard)).toMatchObject({ role: 'viewer', name: 'twin' });
  expect((await people(admin, dashboard)).filter(({ name }) => name === 'twin')).toHaveLength(2);

  const change = await openBrowser(browser, dashboard, WINDOWS);
  await change.page.goto('/');
  await fillSignIn(change.page, 'change', WINDOWS);
  await expect(change.page.getByRole('alert')).toContainText('Your Windows password has expired. Change it on your Windows computer');
  await change.page.screenshot({ path: testInfo.outputPath('must-change.png') });
  // The way next to it is for other passwords
  await change.page.getByRole('button', { name: 'Use a dashboard password instead' }).click();
  await change.page.getByLabel('Dashboard username').fill('priya');
  await change.page.getByLabel('Dashboard password').fill(PASSWORD);
  await change.page.keyboard.press('Enter');
  await expect(change.page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();

  // The primary group counts
  const { body } = await as(admin, dashboard, 'POST', '/api/auth/ad/settings/groups', { name: 'Board' });
  const [board] = JSON.parse(body) as { group: string }[];
  const tryPerson = async (username: string) => JSON.parse((await as(admin, dashboard, 'POST', '/api/auth/ad/settings/person', { username, roles: [{ group: board!.group, role: 'viewer' }] })).body) as Record<string, unknown>;
  expect(await tryPerson('prime')).toMatchObject({ name: 'prime', match: { role: 'viewer' } });
  expect(await tryPerson('locked')).toMatchObject({ problem: 'no-group' });
  await domain.join('Board', 'locked');
  expect(await tryPerson('locked')).toMatchObject({ problem: 'locked' });
  await checkSecrets(dashboard);
});

test('wrong passwords stop here before Windows locks the account', async ({ dashboard, browser, domain, routes }, testInfo) => {
  test.setTimeout(240_000);
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const seen: Record<string, unknown> = {};
  const guess = async (times: number, username = 'tberg', headers: Record<string, string> = {}) => {
    const statuses = [];
    for (let i = 0; i < times; i++) statuses.push((await signInWith(dashboard, username, `guess ${i}`, headers)).status);
    return statuses;
  };
  const tom = await enter(browser, dashboard, 'tberg');
  await expect(accountMenu(tom.page)).toBeVisible();

  // A stranger gets half of the tries, and a name that nobody has looks the same
  seen.stranger = await guess(5);
  expect(seen.stranger).toEqual([401, 401, 429, 429, 429]);
  expect(await guess(5, 'nobody')).toEqual(seen.stranger);
  expect(await guess(5, 'eve')).toEqual(seen.stranger);
  expect(await domain.wrongPasswords('tberg')).toEqual({ count: 2, isLocked: false });
  const stranger = await openBrowser(browser, dashboard, WINDOWS);
  await stranger.page.goto('/');
  await fillSignIn(stranger.page, 'tberg', WINDOWS);
  await expect(stranger.page.getByRole('alert')).toHaveText(/^Too many wrong passwords. Try again in 3[01] minutes. This helps keep your Windows account from being locked.$/);
  await expect(stranger.page.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();
  await shoot(stranger.page, (name) => testInfo.outputPath(name), 'too-many');

  // The browser of Tom still gets in. A stolen session cannot guess on, because a confirmation counts too.
  const device = { cookie: (await tom.headers()).cookie! };
  seen.confirm = [];
  for (let i = 0; i < 4; i++) (seen.confirm as number[]).push((await as(tom, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', password: `guess ${i}` })).status);
  expect(seen.confirm).toEqual([401, 401, 429, 429]);
  expect(await guess(1, 'tberg', device)).toEqual([429]);
  expect(await domain.wrongPasswords('tberg')).toEqual({ count: 4, isLocked: false });
  expect((await as(tom, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', password: WINDOWS })).status).toBe(429);

  // Also after a restart. Later, the right password clears the count here and there.
  await dashboard.stop();
  await dashboard.start();
  expect(await guess(1)).toEqual([429]);
  await skip(dashboard, 2);
  expect(await guess(1)).toEqual([429]);
  await skip(dashboard, 1);
  expect((await signInWith(dashboard, 'tberg', WINDOWS)).status).toBe(200);
  expect(await domain.wrongPasswords('tberg')).toEqual({ count: 0, isLocked: false });

  // Many at once are not more
  const atOnce = await Promise.all(Array.from({ length: 12 }, (_, i) => signInWith(dashboard, 'lena', `guess ${i}`)));
  expect(atOnce.filter(({ status }) => status === 401)).toHaveLength(2);
  expect(await domain.wrongPasswords('lena')).toEqual({ count: 2, isLocked: false });

  // Nobody knows what the server did with a password that it never answered, so that counts too. The line goes dead after the question who it is.
  routes.cutAfter = 1;
  seen.cut = [];
  for (let i = 0; i < 3; i++) {
    routes.connections = 0;
    (seen.cut as number[]).push((await signInWith(dashboard, 'nora', WINDOWS)).status);
  }
  routes.cutAfter = Number.POSITIVE_INFINITY;
  expect(seen.cut).toEqual([503, 503, 429]);
  // That was about Nora, and not about the service account. Many people at once are no reason to stop either.
  const many = Array.from({ length: 10 }, (_, i) => `many${i}`);
  for (const login of many) await domain.addPerson(login, login, WINDOWS, ['Product Team']);
  expect((await Promise.all(many.map((login) => signInWith(dashboard, login, WINDOWS)))).map(({ status }) => status)).toEqual(many.map(() => 200));

  // The right password of somebody who has to change it clears nothing, because Windows goes on counting
  await domain.addPerson('change', 'Change', WINDOWS, ['Product Team']);
  await domain.set('change', { pwdLastSet: '0' });
  const turns = [];
  for (const password of ['wrong 1', WINDOWS, 'wrong 2', WINDOWS]) turns.push((await signInWith(dashboard, 'change', password)).status);
  expect(turns).toEqual([401, 428, 401, 429]);
  // Another spelling is another name, also for a person who exists
  const spellings = [];
  for (const name of ['eve ', 'eve ', 'ghost ', 'ghost ']) spellings.push((await signInWith(dashboard, name, WINDOWS)).status);
  expect(spellings).toEqual([401, 401, 401, 401]);

  // A stricter domain, and a person with a rule that the service account may not read
  await domain.setLockRule(3);
  await domain.addPerson('ada', 'Ada', WINDOWS, ['Product Team']);
  expect(await guess(3, 'ada')).toEqual([401, 429, 429]);
  expect(await domain.wrongPasswords('ada')).toEqual({ count: 1, isLocked: false });
  await domain.setLockRule(10);
  await domain.addPerson('boss', 'Boss', WINDOWS, ['Product Team']);
  await domain.addOwnRule('boss', 3);
  const [team] = JSON.parse((await as(admin, dashboard, 'POST', '/api/auth/ad/settings/groups', { name: 'Product' })).body) as { group: string }[];
  const tryBoss = async () => JSON.parse((await as(admin, dashboard, 'POST', '/api/auth/ad/settings/person', { username: 'boss', roles: [{ group: team!.group, role: 'viewer' }] })).body) as Record<string, unknown>;
  expect(await tryBoss()).toMatchObject({ problem: 'own-rule' });
  // Nobody knows how many tries are safe, so none reaches Windows
  expect((await signInWith(dashboard, 'boss', WINDOWS)).status).toBe(401);
  expect(await guess(3, 'boss')).toEqual([401, 429, 429]); // One more is from the line above
  expect(await domain.wrongPasswords('boss')).toEqual({ count: 0, isLocked: false });
  await skip(dashboard, 3);
  await domain.join('Domain Admins', 'svc-specs');
  expect((await tryBoss()).problem).toBeUndefined();
  // Only one reaches Windows, and it looks as for everybody else
  expect(await guess(3, 'boss')).toEqual([401, 401, 429]);
  expect(await domain.wrongPasswords('boss')).toEqual({ count: 1, isLocked: false });
  await domain.leave('Domain Admins', 'svc-specs');
  await domain.addPerson('ben', 'Ben', WINDOWS, ['Product Team']);
  const device2 = { cookie: (await (await enter(browser, dashboard, 'ben')).headers()).cookie! };
  // A strict domain leaves room for one refused test besides the tries of a person
  await domain.setLockRule(3);
  await setUp(admin, dashboard, domain);
  const tests = [];
  for (const secret of ['one', 'two']) tests.push((await testConnection(admin, dashboard, { certificate: await toFile(domain.caFile), secret })).status);
  expect(tests).toEqual([200, 429]);
  await skip(dashboard, 3);
  await domain.setLockRule(1);
  expect((await signInWith(dashboard, 'nora', WINDOWS, device2)).status).toBe(503);
  const certificate = await toFile(domain.caFile);
  expect(JSON.parse((await testConnection(admin, dashboard, { certificate })).body)).toMatchObject({ problem: 'locks-at-once' });
  await domain.setLockRule(0);
  expect(JSON.parse((await testConnection(admin, dashboard, { certificate })).body)).toMatchObject({ lock: { threshold: 0, tries: 4 } });
  await domain.setLockRule(10);

  // One password on many people: strangers share a limit
  await skip(dashboard, 1);
  // Somebody who has left is a stranger again
  await domain.addPerson('left', 'Left', WINDOWS, ['Product Team']);
  const device3 = { cookie: (await (await enter(browser, dashboard, 'left')).headers()).cookie! };
  inDatabase(dashboard, (db) => db.exec("UPDATE user SET role = 'none' WHERE username = 'ad:left'; DELETE FROM session WHERE userId = (SELECT id FROM user WHERE username = 'ad:left')"));
  const spray = [];
  for (let i = 0; i < 35; i++) spray.push((await signInWith(dashboard, `person${i}`, 'Summer2026!', device3)).status);
  expect(spray.filter((status) => status === 401)).toHaveLength(30);
  expect(spray.slice(30)).toEqual([429, 429, 429, 429, 429]);
  // And whoever was here before goes on
  await domain.addPerson('zoe', 'Zoe', WINDOWS, ['Product Team']);
  expect((await signInWith(dashboard, 'zoe', WINDOWS)).status).toBe(429);
  expect((await signInWith(dashboard, 'zoe', WINDOWS, device2)).status).toBe(200);
  await writeFile(testInfo.outputPath('tries.json'), JSON.stringify({ ...seen, spray }, null, 1));
  await checkSecrets(dashboard, ['guess 1']);
});

test('what changes in Windows counts within 15 minutes, in open tabs and for agents', async ({ dashboard, browser, domain }) => {
  test.setTimeout(400_000);
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const tom = await enter(browser, dashboard, 'tberg');
  const { id } = (await sessionOf(tom, dashboard)) as { id: string };
  const token = await createToken(tom, 'Agent of Tom');
  const agent = await connect(dashboard.url, token);
  const guide = { name: 'spec-workflow-guide', arguments: { projectPath: join(dashboard.root, 'shop') } };
  expect((await agent.callTool(guide)).isError).toBeFalsy();

  // Another role, another name and another username. Still the same person.
  await domain.leave('Product Team', 'tberg');
  await domain.rename('tberg', { login: 'tlind', name: 'Tom Lind' });
  await domain.renameGroup('Developers', 'Makers');
  expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer' });
  await skip(dashboard, 2);
  await expect(tom.page.getByRole('button', { name: 'Tom Lind, Viewer. Account menu' })).toBeVisible({ timeout: 60_000 });
  expect(await sessionOf(tom, dashboard)).toMatchObject({ id, role: 'viewer', username: 'ad:tlind' });
  await expect(agent.callTool(guide)).rejects.toThrow(/403|viewer/);
  await admin.page.goto('/settings/login/directory');
  await expect(admin.page.getByText('Makers')).toBeVisible();
  // Somebody new with the old username is somebody else
  await domain.addPerson('tberg', 'Tom Berg', WINDOWS, ['Developers']);
  const newTom = (await sessionOf(await enter(browser, dashboard, 'tberg'), dashboard)) as { id: string };
  expect(newTom).toMatchObject({ role: 'viewer', username: 'ad:tberg' });
  expect(newTom.id).not.toBe(id);

  await domain.join('Product Team', 'tlind');
  await skip(dashboard, 2);
  await expect.poll(() => ask(dashboard, token), checked).toBe('works');
  // Somebody can lock an account from anywhere. That must not throw anybody out.
  await domain.typeWrongPassword('tlind', 10);
  expect(await domain.wrongPasswords('tlind')).toMatchObject({ isLocked: true });
  const lastCheck = () => Number(inDatabase(dashboard, (db) => db.prepare('SELECT checkedAt FROM directory_person WHERE userId = ?').get(id))!.checkedAt);
  const before = lastCheck();
  await skip(dashboard, 2);
  await expect.poll(lastCheck, checked).toBeGreaterThan(before);
  expect(await ask(dashboard, token)).toBe('works');
  await domain.set('tlind', { lockoutTime: '0' });

  // Somebody whom the service account may not read any more keeps the session, and the others are still checked
  const hidden = await enter(browser, dashboard, 'lena');
  const gone = await enter(browser, dashboard, 'nora');
  await domain.hide('lena', 'svc-specs');
  await domain.set('nora', { userAccountControl: '514' });
  await skip(dashboard, 2);
  await expect.poll(() => sessionOf(gone, dashboard), checked).toBe(401);
  expect(await sessionOf(hidden, dashboard)).toMatchObject({ role: 'viewer' });
  expect((await signInWith(dashboard, 'lena', WINDOWS)).status).toBe(401);
  await domain.remove('lena');
  await domain.addPerson('lena', 'Lena Novak', WINDOWS, ['Engineering']);

  // Everything else that ends the account ends the session and the token, and nobody is deleted
  const ends: [string, () => Promise<void>, () => Promise<void>][] = [
    ['disabled', () => domain.set('tlind', { userAccountControl: '514' }), () => domain.set('tlind', { userAccountControl: '512' })],
    ['expired', () => domain.expire('tlind', new Date(Date.now() - 60_000)), () => domain.set('tlind', { accountExpires: '0' })],
    ['no group', async () => { await domain.leave('Product Team', 'tlind'); await domain.leave('Engineering', 'tlind'); }, () => domain.join('Product Team', 'tlind')],
    ['another password', () => domain.setPassword('tlind', 'Windows-Passw0rd-2'), () => domain.setPassword('tlind', WINDOWS)],
    ['deleted', () => domain.remove('tlind'), async () => undefined],
  ];
  for (const [what, end, undo] of ends) {
    const member = await enter(browser, dashboard, 'tlind');
    expect(await sessionOf(member, dashboard), what).toMatchObject({ id, role: 'reviewer' });
    const fresh = await createToken(member, `Agent before: ${what}`);
    await end();
    await skip(dashboard, 2);
    await expect.poll(() => sessionOf(member, dashboard), checked).toBe(401);
    expect(await ask(dashboard, fresh), what).toContain('401');
    expect((await people(admin, dashboard)).find((person) => person.id === id)).toMatchObject({ role: what === 'another password' ? 'reviewer' : 'none' });
    await undo();
    await member.context.close();
  }
  await admin.page.goto('/settings/people');
  await expect(admin.page.getByRole('row', { name: /Tom Lind/ })).toContainText('No access in Active Directory');

  // A new password also counts at the next sign-in, without waiting
  const lena = await enter(browser, dashboard, 'lena');
  await domain.setPassword('lena', 'Windows-Passw0rd-3');
  const lena2 = await enter(browser, dashboard, 'lena', 'Windows-Passw0rd-3');
  expect(await sessionOf(lena2, dashboard)).toMatchObject({ role: 'viewer' });
  expect(await sessionOf(lena, dashboard)).toBe(401);
  await agent.close();
});

test('a person who was removed stays out until an admin allows it, and a changed role counts at once', async ({ dashboard, browser, domain }) => {
  test.setTimeout(150_000);
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const { page } = admin;
  const tom = await enter(browser, dashboard, 'tberg');
  const token = await createToken(tom, 'Agent of Tom');
  await page.goto('/settings/login/directory');
  await page.getByRole('combobox', { name: 'Role for Product Team' }).selectOption('Viewer');
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(tom.page.getByRole('button', { name: 'Tom Berg, Viewer. Account menu' })).toBeVisible();
  expect(await ask(dashboard, token)).toContain('403');

  await page.goto('/settings/people');
  await page.getByRole('button', { name: 'Actions for Tom Berg' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(page.getByRole('dialog')).toContainText('They cannot sign in again until an admin allows it.');
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(tom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await ask(dashboard, token)).toContain('401');
  const count = await domain.wrongPasswords('tberg');
  await fillSignIn(tom.page, 'tberg', WINDOWS);
  await expect(tom.page.getByRole('alert')).toContainText('Sign-in failed.');
  expect(await domain.wrongPasswords('tberg')).toEqual(count);
  await skip(dashboard, 2);
  await expect(page.getByRole('row', { name: /Tom Berg/ })).toContainText('Removed. Cannot come back');
  const id = await idOf(admin, dashboard, 'ad:tberg');
  expect((await as(admin, dashboard, 'POST', `/api/auth/people/${id}/allow`, {})).status).toBe(401);
  await page.getByRole('button', { name: 'Actions for Tom Berg' }).click();
  await page.getByRole('menuitem', { name: 'Allow again' }).click();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Allow again' }).click();
  await expect(page.getByRole('row', { name: /Tom Berg/ })).toHaveCount(0);
  await fillSignIn(tom.page, 'tberg', WINDOWS);
  await expect(tom.page.getByRole('button', { name: 'Tom Berg, Viewer. Account menu' })).toBeVisible();
});

test('when the domain does not answer, people stay, others wait, and the admin gets in', async ({ dashboard, browser, domain, routes }, testInfo) => {
  test.setTimeout(240_000);
  const admin = await openAdmin(browser, dashboard);
  await routes.toDomain(DC2);
  await setUp(admin, dashboard, domain, { servers: [DC1, DC2] });
  const tom = await enter(browser, dashboard, 'tberg');
  const token = await createToken(tom, 'Agent of Tom');

  // The line to the first one goes dead at some moment, also while the service account signs in there. That is no refusal, and the second one answers.
  for (const message of [1, 2, 3, 4]) {
    await skip(dashboard, 1); // A silent server is asked last for a while
    routes.cutAt = { name: DC1, message };
    expect((await signInWith(dashboard, 'lena', WINDOWS)).status, `cut at ${message}`).toBe(200);
  }
  // No answer at all holds up nobody for long, and is no refusal either, also when the dashboard stops at that moment
  await skip(dashboard, 1);
  const many = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
  for (const login of many) await domain.addPerson(login, login, WINDOWS, ['Product Team']);
  // Cut for several people at once
  routes.cutAt = { name: DC1, message: 3 };
  expect((await Promise.all(many.map((login) => signInWith(dashboard, login, WINDOWS)))).map(({ status }) => status)).toEqual(many.map(() => 200));
  await skip(dashboard, 1);
  routes.cutAt = { name: DC1, message: 3, isSilent: true };
  const began = Date.now();
  expect((await Promise.all(many.map((login) => signInWith(dashboard, login, WINDOWS)))).map(({ status }) => status)).toEqual(many.map(() => 200));
  expect(Date.now() - began).toBeLessThan(15_000);
  await skip(dashboard, 1);
  // Silent only after the service account has signed in: this one is lost, and the next one goes to the second server
  routes.cutAt = { name: DC1, message: 5, isSilent: true };
  expect((await signInWith(dashboard, 'lena', WINDOWS)).status).toBe(503);
  expect((await signInWith(dashboard, 'lena', WINDOWS)).status).toBe(200);
  await skip(dashboard, 1);
  routes.cutAt = { name: DC1, message: 3, isSilent: true };
  const unanswered = signInWith(dashboard, 'lena', WINDOWS).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  await dashboard.stop();
  await unanswered;
  routes.cutAt = undefined;
  await dashboard.start();
  expect((await signInWith(dashboard, 'lena', WINDOWS)).status).toBe(200);
  await routes.toNowhere(DC1);
  const lena = await enter(browser, dashboard, 'lena');
  await expect(accountMenu(lena.page)).toBeVisible();
  await routes.toNowhere(DC2);
  const visitor = await openBrowser(browser, dashboard, WINDOWS);
  await visitor.page.goto('/');
  await fillSignIn(visitor.page, 'nora', WINDOWS);
  await expect(visitor.page.getByRole('alert')).toContainText('Your company server does not answer.');
  await visitor.page.screenshot({ path: testInfo.outputPath('down.png') });
  await visitor.page.getByRole('button', { name: 'Use a dashboard password instead' }).click();
  await visitor.page.getByLabel('Dashboard username').fill('priya');
  await visitor.page.getByLabel('Dashboard password').fill(PASSWORD);
  await visitor.page.keyboard.press('Enter');
  await expect(visitor.page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
  await admin.page.goto('/settings/login/directory');
  await expect(admin.page.getByText('Nobody can sign in with Active Directory right now')).toBeVisible();
  await expect(admin.page.getByText(/^dc[12]\.corp\.example does not answer on port 636$/)).toBeVisible();

  // No answer is not the answer that somebody has left. After a day without one, agents stop.
  await skip(dashboard, 2);
  await new Promise((resolve) => setTimeout(resolve, 12_000));
  expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer' });
  expect(await ask(dashboard, token)).toBe('works');
  // The clock of the dashboard went back with its restart, so this is a little more than a day
  inDatabase(dashboard, (db) => db.prepare('UPDATE directory_person SET checkedAt = checkedAt - ?').run(26 * HOUR));
  expect(await ask(dashboard, token)).toContain('This token is paused.');
  await admin.page.goto('/settings/tokens');
  await expect(admin.page.getByText('Paused: Tom Berg has no access, or Active Directory does not answer')).toBeVisible();
  await routes.toDomain(DC1);
  await skip(dashboard, 1);
  await expect.poll(() => ask(dashboard, token), checked).toBe('works');
  await expect.poll(() => dashboard.log).toContain('Active Directory: it works again');

  // The service account has another password. The dashboard tries the old one once, and not again and again.
  // Windows forgives the last few, so there are some in between
  for (const next of ['Svc-Passw0rd-4', 'Svc-Passw0rd-3', 'Svc-Passw0rd-2']) await domain.setPassword('svc-specs', next);
  const { count } = await domain.wrongPasswords('svc-specs');
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await signInWith(dashboard, 'nora', WINDOWS)).status);
  expect(statuses).toEqual([503, 503, 503, 503]);
  expect(await domain.wrongPasswords('svc-specs')).toEqual({ count: count + 1, isLocked: false });
  await admin.page.goto('/settings/login/directory');
  await expect(admin.page.getByText(`${DC1} refuses the service account`)).toBeVisible();
  // Not for an open tab either
  const certificate = { servers: [DC1, DC2], secret: undefined, password: undefined };
  expect((await testConnection(admin, dashboard, certificate)).status).toBe(400);
  // Also later, because nobody knows when Windows forgets
  await skip(dashboard, 4);
  await new Promise((resolve) => setTimeout(resolve, 12_000));
  expect((await signInWith(dashboard, 'nora', WINDOWS)).status).toBe(503);
  expect(await domain.wrongPasswords('svc-specs')).toEqual({ count: count + 1, isLocked: false });
  // The admin enters the new one, and it works at once
  await admin.page.getByRole('button', { name: 'Connection' }).click();
  await admin.page.getByLabel('Domain controllers').fill(DC1);
  await expect(admin.page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
  await admin.page.getByLabel('Password of the service account').fill('Svc-Passw0rd-2');
  await admin.page.getByLabel('Your dashboard password').fill(PASSWORD);
  await admin.page.getByRole('button', { name: 'Test', exact: true }).click();
  await admin.page.getByRole('button', { name: 'Next: roles' }).click();
  await admin.page.getByLabel('Your dashboard password').fill(PASSWORD);
  await admin.page.getByRole('button', { name: 'Save' }).click();
  await expect(admin.page.getByText('Saved. New roles count at once.')).toBeVisible();
  expect((await signInWith(dashboard, 'nora', WINDOWS)).status).toBe(200);
  await domain.setPassword('svc-specs', SERVICE.password);
  await checkSecrets(dashboard, ['Svc-Passw0rd-2']);
});

test('sessions last 12 hours, changes need the Windows password, and one local admin stays', async ({ dashboard, browser, domain }, testInfo) => {
  test.setTimeout(150_000);
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const nora = await enter(browser, dashboard, 'nora');
  const { id } = (await sessionOf(nora, dashboard)) as { id: string };
  await accept(browser, dashboard, await invite(admin, 'Ben Ode', 'ben', 'Viewer'), 'the password of ben');
  const ben = await idOf(admin, dashboard, 'ben');
  const me = await idOf(admin, dashboard, 'priya');

  // A session alone is not enough, and neither is another password
  const settings = JSON.parse((await as(admin, dashboard, 'GET', '/api/auth/ad/settings')).body) as { settings: { roles: object[]; maxTries: number } };
  const { roles, maxTries } = settings.settings;
  for (const [method, path, body] of [['PUT', `/api/auth/people/${ben}`, { role: 'admin' }], ['POST', '/api/auth/tokens', { name: 'agent' }], ['POST', '/api/auth/people', { name: 'Eve', username: 'eve', role: 'reviewer' }], ['POST', `/api/auth/people/${ben}/link`, {}], ['DELETE', '/api/auth/ad/settings', {}], ['PUT', '/api/auth/ad/settings', { roles, maxTries }], ['DELETE', `/api/auth/people/${me}`, {}]] as const) {
    for (const proof of [{}, { confirmation: 'x'.repeat(43) }]) expect((await as(nora, dashboard, method, path, { ...body, ...proof })).status, `${method} ${path}`).toBe(401);
  }
  expect((await as(nora, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', password: PASSWORD })).status).toBe(401);
  expect((await as(nora, dashboard, 'POST', '/api/auth/password', { current: WINDOWS, password: 'a new password for nora' })).status).toBe(401);
  const { page } = nora;
  await page.goto('/settings/people');
  await page.getByLabel('Role of Ben Ode').selectOption('Admin');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Your Windows password').fill(WINDOWS);
  await page.screenshot({ path: testInfo.outputPath('confirm.png') });
  await dialog.getByRole('button', { name: 'Make admin' }).click();
  await expect(page.getByLabel('Role of Ben Ode')).toHaveValue('admin');
  await page.goto('/connect');
  await page.getByLabel('Name of the agent').fill('Claude Code');
  await page.getByLabel('Your Windows password').fill(WINDOWS);
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.locator('pre').first()).toContainText('Bearer swm_');
  // Somebody who is no admin any more in the domain changes nothing, also before the next check
  const signInAgain = async () => {
    if (!(await domain.isIn('Spec Admins', 'nora'))) await domain.join('Spec Admins', 'nora');
    await signInWith(dashboard, 'nora', WINDOWS);
  };
  await domain.join('Developers', 'nora');
  await domain.leave('Spec Admins', 'nora');
  expect((await as(nora, dashboard, 'POST', '/api/auth/people', { name: 'Eve', username: 'eve', role: 'admin', password: WINDOWS })).status).toBe(403);
  await signInAgain();
  await domain.leave('Spec Admins', 'nora');
  expect((await testConnection(nora, dashboard, { secret: 'a guess', password: WINDOWS })).status).toBe(403);
  await domain.leave('Developers', 'nora');
  await domain.join('Spec Admins', 'nora');
  expect((await as(nora, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', password: WINDOWS })).status).toBe(403);
  await signInWith(dashboard, 'nora', WINDOWS);
  // An account that ended in the meantime confirms nothing
  await domain.set('nora', { userAccountControl: '514' });
  expect((await as(nora, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', password: WINDOWS })).status).toBe(401);
  await domain.set('nora', { userAccountControl: '512' });

  // An admin of the domain does not count as the last one
  await as(admin, dashboard, 'PUT', `/api/auth/people/${ben}`, { role: 'viewer', password: PASSWORD });
  expect((await as(nora, dashboard, 'DELETE', `/api/auth/people/${me}`, { password: WINDOWS })).status).toBe(409);
  expect((await as(nora, dashboard, 'PUT', `/api/auth/people/${me}`, { role: 'viewer', password: WINDOWS })).status).toBe(409);

  const [session] = inDatabase(dashboard, (db) => db.prepare('SELECT id, createdAt, expiresAt FROM session WHERE userId = ?').all(id)) as { id: string; createdAt: string; expiresAt: string }[];
  expect(Math.abs(Date.parse(session!.expiresAt) - Date.parse(session!.createdAt) - 12 * HOUR)).toBeLessThan(2_000);
  const age = (ms: number) => inDatabase(dashboard, (db) => db.prepare('UPDATE session SET expiresAt = ? WHERE id = ?').run(new Date(Date.parse(session!.expiresAt) - ms).toISOString(), session!.id));
  age(12 * HOUR - 60_000);
  expect(await sessionOf(nora, dashboard)).toMatchObject({ role: 'admin' });
  age(12 * HOUR + 1_000);
  expect(await sessionOf(nora, dashboard)).toBe(401);
});

test('off and on again removes nobody, another domain is other people, and it works next to the company login', async ({ dashboard, browser, domain }, testInfo) => {
  test.setTimeout(150_000);
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const tom = await enter(browser, dashboard, 'tberg');
  const { id } = (await sessionOf(tom, dashboard)) as { id: string };
  const token = await createToken(tom, 'Agent of Tom');
  const { page } = admin;
  await page.goto('/settings/login/directory');
  await page.getByRole('button', { name: 'Turn off' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('People who can no longer sign in with it: 1 Access tokens that stop: 1 Nobody is removed.');
  await dialog.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.screenshot({ path: testInfo.outputPath('turn-off.png') });
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await expect(tom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(tom.page.getByLabel('Windows username')).toHaveCount(0);
  expect(await ask(dashboard, token)).toContain('403');
  expect((await signInWith(dashboard, 'tberg', WINDOWS)).status).toBe(409);

  // The saved password goes only to the same servers, with the same certificate
  for (const change of [{ servers: [DC2] }, { servers: [DC1, DC2] }, { account: 'nora@corp.example' }, { certificate: '' }]) expect((await testConnection(admin, dashboard, { secret: undefined, ...change })).status, JSON.stringify(change)).toBe(400);
  await page.goto('/settings/login/directory');
  await expect(page.getByText(/^Corp Test Root CA, valid until/)).toBeVisible();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.getByRole('button', { name: 'Next: roles' }).click();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Turn on Active Directory' }).click();
  await expect(page.getByText('Active Directory is on')).toBeVisible();
  expect(await sessionOf(await enter(browser, dashboard, 'tberg'), dashboard)).toMatchObject({ id });
  expect(await ask(dashboard, token)).toBe('works');
  // The connection that is on can be tested at any time
  expect(JSON.parse((await testConnection(admin, dashboard, { secret: undefined, password: undefined })).body)).toMatchObject({ domain: 'corp.example' });

  // Both ways of a company at once. The other one needs a public name.
  await dashboard.stop();
  dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS = 'specs.example.com';
  await dashboard.start();
  inDatabase(dashboard, (db) => db.prepare("INSERT INTO sign_in_method (method, isOn, settings, secret) VALUES ('sso', 1, ?, 'x')").run(JSON.stringify({ kind: 'okta', issuer: 'https://acme.okta.com', clientId: 'x', name: 'Acme login', claim: 'groups', address: 'https://specs.example.com', roles: [{ group: 'x', role: 'viewer' }] })));
  const both = await openBrowser(browser, dashboard, WINDOWS);
  await both.page.goto('/');
  await expect(both.page.getByRole('link', { name: 'Continue with Acme login' })).toBeFocused();
  await shoot(both.page, (name) => testInfo.outputPath(name), 'both');
  await fillSignIn(both.page, 'lena', WINDOWS);
  await expect(both.page.getByRole('button', { name: 'Lena Novak, Viewer. Account menu' })).toBeVisible();
  await page.goto('/settings/login');
  for (const way of ['Dashboard password', 'Company login', 'Active Directory']) await expect(page.getByRole('listitem').filter({ hasText: new RegExp(`^${way}`) })).toContainText('On');

  // The same servers, and behind them another domain
  inDatabase(dashboard, (db) => {
    const settings = JSON.parse(String(db.prepare("SELECT settings FROM sign_in_method WHERE method = 'ad'").get()!.settings)) as { domain: { id: string } };
    settings.domain.id = 'f'.repeat(32);
    db.prepare("UPDATE sign_in_method SET settings = ? WHERE method = 'ad'").run(JSON.stringify(settings));
  });
  expect((await signInWith(dashboard, 'tberg', WINDOWS)).status).toBe(503);
  expect(await ask(dashboard, token)).toContain('403');
  await page.goto('/settings/people');
  await expect(page.getByRole('row', { name: /Tom Berg/ })).toContainText('Earlier domain');
});

test('signing in with Windows counts for a password change that is under way', async ({ dashboard, browser, domain }) => {
  const admin = await openAdmin(browser, dashboard);
  await setUp(admin, dashboard, domain);
  const nameOf = async (cookie: string) => {
    const reply = await call(dashboard.url, 'GET', '/api/auth/session', { origin: dashboard.url, cookie });
    return reply.status === 200 ? (JSON.parse(reply.body) as { name: string }).name : reply.status;
  };
  let password = PASSWORD;
  // Tom signs in on the browser of Priya, whose new password has no answer there yet
  for (const isWindowsFirst of [true, false]) {
    const headers = { origin: dashboard.url, cookie: cookieOf(await signIn(dashboard, password, {}, 'priya')) };
    const enterTom = () => signInWith(dashboard, 'tberg', WINDOWS, headers);
    const early = isWindowsFirst ? enterTom() : undefined;
    const changed = await call(dashboard.url, 'POST', '/api/auth/password', headers, { current: password, password: (password += '!') });
    expect(changed.status, changed.body).toBe(200);
    const entered = await (early ?? enterTom());
    expect(entered.status, entered.body).toBe(200);
    expect([await nameOf(cookieOf(entered)), await nameOf(cookieOf(changed))], `Windows first: ${isWindowsFirst}`).toEqual(['Tom Berg', 401]);
  }
});

test('the mode of the login, a quick tunnel, and a database from before', async ({ dashboard, browser, domain }, testInfo) => {
  test.setTimeout(150_000);
  const admin = await openAdmin(browser, dashboard);
  await dashboard.stop();
  // As the version before this one left it, with somebody who has to wait
  makeOlder(dashboard, 3);
  inDatabase(dashboard, (db) => db.prepare("INSERT INTO try (key, count, until) VALUES ('local nobody', 7, ?)").run(Date.now() + 60_000));
  await dashboard.start();
  expect((await signIn(dashboard, PASSWORD, {}, 'nobody')).status).toBe(429);
  expect(await sessionOf(admin, dashboard)).toMatchObject({ username: 'priya' });
  await setUp(admin, dashboard, domain);
  const nora = await enter(browser, dashboard, 'nora');
  await expect(accountMenu(nora.page)).toBeVisible();

  // Anybody can open a quick tunnel, so nobody can try Windows passwords through one
  await dashboard.stop();
  dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS = '.trycloudflare.com';
  await dashboard.start();
  expect(dashboard.log).toContain('Nobody can sign in with Active Directory while SPEC_WORKFLOW_ALLOWED_HOSTS has a name of a quick tunnel');
  expect(await sessionOf(nora, dashboard)).toBe(401);
  expect((await signInWith(dashboard, 'nora', WINDOWS)).status).toBe(409);
  await nora.page.goto('/');
  await expect(nora.page.getByLabel('Username')).toBeVisible();
  await expect(nora.page.getByLabel('Windows username')).toHaveCount(0);
  await admin.page.goto('/settings/login/directory');
  await expect(admin.page.getByText('This does not work with a quick tunnel')).toBeVisible();
  await admin.page.screenshot({ path: testInfo.outputPath('quick-tunnel.png') });
  await expect(admin.page.getByRole('button', { name: 'Turn off' })).toBeVisible();
  await dashboard.stop();
  delete dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS;

  // No link for somebody whose password is in Windows
  await dashboard.start();
  expect(dashboard.run(['--auth-link', 'ad:nora'])).toMatchObject({ code: 1, text: expect.stringContaining('The usernames are: priya') });
  expect((await signInWith(dashboard, 'nora', WINDOWS)).status).toBe(200);

  // One password again: nothing of the domain stays
  await dashboard.stop();
  await dashboard.start(['--auth', 'password']);
  expect(dashboard.log).toContain('the one of Priya Shah. 1 other people were removed');
  expect(inDatabase(dashboard, (db) => ['user', 'directory_person', 'sign_in_method'].map((table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n))).toEqual([1, 0, 0]);
  expect((await signInWith(dashboard, 'nora', WINDOWS)).status).toBe(409);
});

test.describe('one password', () => {
  test.use({ args: ['--auth', 'password'] });
  test('has no Active Directory', async ({ dashboard }) => {
    const headers = { origin: dashboard.url, cookie: await setPassword(dashboard) };
    expect((await call(dashboard.url, 'GET', '/api/auth/ad/settings', headers)).status).toBe(409);
    expect((await signInWith(dashboard, 'tberg', WINDOWS)).status).toBe(409);
  });
});
