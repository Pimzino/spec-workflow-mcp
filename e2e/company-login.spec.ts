import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { FakeProvider, strangeKey } from './helpers/fake-provider';
import { Keycloak, SECRET, type Company } from './helpers/keycloak';
import { accept, call, connect, cookieOf, createFirstAdmin, inDatabase, invite, makeOlder, openBrowser, PASSWORD, REFUSED, setPassword, shoot, signIn, test as base, type Member, type Reply } from './helpers/login';
import { Network } from './helpers/network';
import { askEverything, type Visitors } from './helpers/routes';
import { expect } from './helpers/test';

const NAME = 'specs.example.com';
const URL_ = `https://${NAME}`;
const NEW_NAME = 'new.example.com';
const KEYCLOAK = 'login.acme.example';
/** Names of the real providers. In these tests, a program on this computer plays them. */
const [ENTRA, OKTA, GOOGLE, OTHER] = ['login.microsoftonline.com', 'acme.okta.com', 'accounts.google.com', 'login.other.example'] as const;
const TENANT = `https://${ENTRA}/11111111-2222-3333-4444-555555555555/v2.0`;
const COMPANY_PASSWORD = 'the company password';
const REDIRECT = `${URL_}/api/auth/callback/sso`;
const HOUR = 60 * 60 * 1000;

let companies = 0;
const test = base.extend<{ company: Company; fake: FakeProvider; issuer: string }, { net: Network; keycloak: Keycloak }>({
  net: [
    async ({}, use) => {
      const net = await Network.create([NAME, NEW_NAME, KEYCLOAK, ENTRA, OKTA, GOOGLE, OTHER]);
      await use(net);
      await net.close();
    },
    { scope: 'worker' },
  ],
  keycloak: [
    async ({ net }, use) => {
      const keycloak = await Keycloak.start(process.env.KEYCLOAK_HOME!, `https://${KEYCLOAK}`);
      net.route(KEYCLOAK, keycloak.port);
      await use(keycloak);
      await keycloak.stop();
    },
    { scope: 'worker', timeout: 150_000 },
  ],
  args: async ({}, use) => use(['--auth', 'accounts']),
  env: async ({ net }, use) => use({ ...net.env, SPEC_WORKFLOW_ALLOWED_HOSTS: NAME }),
  // A company for each test, so that nobody is signed in there from the test before
  company: async ({ keycloak }, use) => {
    const company = await keycloak.addCompany(`acme-${++companies}`, REDIRECT, ['Spec Admins', 'Product Team', 'Developers', 'Canteen'], [
      { username: 'nora', name: 'Nora Lind', email: 'nora@acme.example', groups: ['Spec Admins', 'Developers'] },
      { username: 'tom', name: 'Tom Berg', email: 'tom@acme.example', groups: ['Product Team', 'Developers'] },
      { username: 'lena', name: 'Lena Novak', email: 'lena@acme.example', groups: ['Developers'] },
      { username: 'eve', name: 'Eve Stone', email: 'eve@acme.example', groups: ['Canteen'] },
    ], COMPANY_PASSWORD);
    await use(company);
    await company.remove();
  },
  issuer: [`https://${OTHER}`, { option: true }],
  fake: async ({ net, issuer }, use) => {
    const fake = await FakeProvider.start(issuer);
    net.route(new URL(issuer).hostname, fake.port);
    await use(fake);
    net.route(new URL(issuer).hostname);
    await fake.stop();
  },
  allowErrors: [/401|403|404|409|410|429/],
});

test.describe.configure({ mode: 'default' });
// Keycloak is a program of its own, see docs/DEVELOPMENT.md. CI always has it.
test.skip(!process.env.KEYCLOAK_HOME && !process.env.CI, 'Set KEYCLOAK_HOME to the folder of Keycloak');
test.beforeEach(({ net, dashboard }) => net.route(NAME, Number(new URL(dashboard.url).port)));

const ROLES = [['Spec Admins', 'Admin'], ['Product Team', 'Reviewer'], ['Developers', 'Viewer']] as const;

const open = (browser: Browser, dashboard: Dashboard, net: Network) => openBrowser(browser, dashboard, '', { url: URL_, proxy: net.proxy });
const as = async (member: Member, dashboard: Dashboard, method: string, path: string, body?: unknown) => call(dashboard.url, method, path, await member.headers(), body);

async function openAdmin(browser: Browser, dashboard: Dashboard, net: Network): Promise<Member & { projectId: string }> {
  const admin = await createFirstAdmin(browser, dashboard, dashboard.log, { url: URL_, proxy: net.proxy });
  return { ...admin, projectId: await dashboard.addProject('shop', { ...(await admin.headers()) }) };
}

/** What people do on the page of Keycloak. */
async function signInAtKeycloak(page: Page, username: string, password = COMPANY_PASSWORD) {
  await expect(page.locator('#password')).toBeVisible();
  // It knows who it is when somebody has to show it again
  const field = page.locator('input#username');
  if (await field.isVisible()) await field.fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#password').press('Enter');
}

const fillConnectionAs = async (page: Page, provider: string, issuer: string) => {
  await page.getByLabel('Provider', { exact: true }).selectOption(provider);
  await page.getByLabel('Address of the provider (issuer)').fill(issuer);
  await page.getByLabel('Client ID').fill('spec-workflow');
  await page.getByLabel('Client secret').fill(SECRET);
};

const fillConnection = async (page: Page, { provider = 'Keycloak', issuer, secret = SECRET, name = 'Acme login' }: { provider?: string; issuer?: string; secret?: string; name?: string }) => {
  await page.goto('/settings/login/company');
  await page.getByLabel('Provider', { exact: true }).selectOption(provider);
  if (issuer) await page.getByLabel('Address of the provider (issuer)').fill(issuer);
  await page.getByLabel('Client ID').fill('spec-workflow');
  await page.getByLabel('Client secret').fill(secret);
  await page.getByLabel('Name of the login').fill(name);
};

/** The password is asked for when the provider is not the one that is on. */
const pressTest = async (page: Page) => {
  const button = page.getByRole('button', { name: /^Test( again)?$/ });
  await expect(button).toBeVisible();
  const password = page.getByLabel('Your dashboard password').filter({ visible: true });
  if (await password.count()) await password.fill(PASSWORD);
  await button.click();
};

const testConnection = async (page: Page) => {
  await pressTest(page);
  await page.getByRole('button', { name: 'Next: roles' }).click();
  await expect(page.getByRole('heading', { name: 'Who may sign in' })).toBeFocused();
};

const addGroups = async (page: Page, roles: readonly (readonly [string, string])[]) => {
  for (const [group, role] of roles) {
    await page.getByRole('button', { name: 'Add group' }).click();
    const row = page.getByRole('region', { name: 'Who may sign in' }).getByRole('listitem').last();
    await row.getByRole('textbox').fill(group);
    await row.getByRole('combobox').selectOption(role);
  }
};

/** The whole set-up on the page, as an admin does it. */
async function setUp(admin: Member, company: Company, roles: readonly (readonly [string, string])[] = ROLES): Promise<void> {
  const { page } = admin;
  await fillConnection(page, { issuer: company.issuer });
  await testConnection(page);
  await addGroups(page, roles);
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Turn on the company login' }).click();
  await expect(page.getByText('The company login is on')).toBeVisible();
}

/** The same without the page, for tests about something else. */
async function setUpWith(admin: Member, dashboard: Dashboard, connection: object, roles: { group: string; role: string }[]): Promise<void> {
  const tested = await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { clientId: 'spec-workflow', name: 'Acme login', secret: SECRET, password: PASSWORD, ...connection });
  const { tested: id } = JSON.parse(tested.body) as { tested?: string };
  expect(id, tested.body).toBeTruthy();
  const saved = await as(admin, dashboard, 'PUT', '/api/auth/sso/settings', { tested: id, roles, password: PASSWORD });
  expect(saved.status, saved.body).toBe(200);
}

async function enter(browser: Browser, dashboard: Dashboard, net: Network, username: string): Promise<Member> {
  const member = await open(browser, dashboard, net);
  await member.page.goto('/');
  await member.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await signInAtKeycloak(member.page, username);
  return member;
}

const accountMenu = (page: Page) => page.getByRole('button', { name: /Account menu/ });
const sessionOf = async (member: Member, dashboard: Dashboard) => {
  const reply = await as(member, dashboard, 'GET', '/api/auth/session');
  return reply.status === 200 ? (JSON.parse(reply.body) as { role: string; method: string; username: string; id: string }) : reply.status;
};
const people = async (admin: Member, dashboard: Dashboard) => JSON.parse((await as(admin, dashboard, 'GET', '/api/auth/people')).body) as { id: string; name: string; username: string; role: string; method: string; isOld: boolean }[];
const idOf = async (admin: Member, dashboard: Dashboard, username: string) => (await people(admin, dashboard)).find((person) => person.username === username)!.id;

/** Presses the button that opens the provider, and signs in there again. */
async function confirmAt(page: Page, username: string, name = 'Confirm with Acme login') {
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name }).click();
  const at = await popup;
  await signInAtKeycloak(at, username);
  await at.waitForEvent('close');
}

/** Makes a token on the page, as somebody with the company login does. */
async function createToken(member: Member, username: string, name: string): Promise<string> {
  const { page } = member;
  await page.goto('/settings/tokens');
  await page.getByRole('button', { name: 'New token' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name of the agent').fill(name);
  await expect(dialog.getByRole('button', { name: 'Create token' })).toBeDisabled();
  await confirmAt(page, username);
  await expect(dialog.getByText('Confirmed.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Create token' }).click();
  await expect(page.getByRole('heading', { name: `Token for “${name}”` })).toBeFocused();
  return (await page.getByText(/^swm_[\w-]{43}$/).innerText()).trim();
}

test('an admin sets it up, tries it, and each group gets its role', async ({ dashboard, browser, net, company }, testInfo) => {
  test.setTimeout(240_000);
  const out = (name: string) => testInfo.outputPath(name);
  const admin = await openAdmin(browser, dashboard, net);
  const { page } = admin;
  // A local person with the email address and the name of somebody in the company
  const local = await accept(browser, dashboard, (await invite(admin, 'Tom Berg', 'tom', 'Viewer')).replace(URL_, dashboard.url), 'the password of tom');

  await page.goto('/settings/login');
  await expect(page.getByRole('listitem').filter({ hasText: /^Company login/ })).toContainText('Off');
  await shoot(page, out, '01-methods');
  await page.getByRole('link', { name: 'Set up: Company login' }).click();
  await expect(page.getByText(REDIRECT)).toBeVisible();
  // On localhost, nobody could come back from the provider
  const here = await openBrowser(browser, dashboard, '');
  await here.page.goto('/');
  await here.page.getByLabel('Username').fill('priya');
  await here.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await here.page.keyboard.press('Enter');
  await expect(accountMenu(here.page)).toBeVisible();
  await here.page.goto('/settings/login/company');
  await expect(here.page.getByRole('link', { name: URL_ })).toHaveAttribute('href', `${URL_}/settings/login/company`);
  await expect(here.page.getByLabel('Client ID')).toHaveCount(0);
  await here.context.close();
  await shoot(page, out, '02-connection-empty');

  // What goes wrong says what to do
  await fillConnection(page, { issuer: `https://${KEYCLOAK}/realms/nobody` });
  await pressTest(page);
  await expect(page.getByText('This is not the address of a provider')).toHaveCount(2); // In the list and at the field
  await expect(page.getByText('Check the name of the realm.')).toBeVisible();
  await expect(page.getByLabel('Address of the provider (issuer)')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Next: roles' })).toBeDisabled();
  await shoot(page, out, '03-wrong-address');
  await page.getByLabel('Address of the provider (issuer)').fill('https://nobody.example');
  await pressTest(page);
  await expect(page.getByText('The provider does not answer')).toBeVisible();

  // A wrong secret shows when somebody signs in
  await page.getByLabel('Address of the provider (issuer)').fill(company.issuer);
  await page.getByLabel('Client secret').fill('wrong');
  await testConnection(page);
  await confirmAt(page, 'tom', 'Sign in to try');
  await expect(page.getByText('The client ID or the client secret is wrong.')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Address of the provider (issuer)')).toHaveValue(company.issuer);
  await page.getByLabel('Client secret').fill(SECRET);
  await pressTest(page);
  await expect(page.getByText('It offers a safe sign-in')).toBeVisible();
  await shoot(page, out, '04-tested');
  await page.getByRole('button', { name: 'Next: roles' }).click();

  // Trying it shows the groups, and one click adds them. Nobody is signed in by that.
  await addGroups(page, [ROLES[0]]);
  await confirmAt(page, 'tom', 'Sign in to try');
  await expect(page.getByText('Tom Berg cannot sign in, because this person is in none of these groups.')).toBeVisible();
  await page.getByRole('button', { name: 'Product Team' }).click();
  await page.getByRole('combobox', { name: 'Role for Product Team' }).selectOption('Reviewer');
  await expect(page.getByText('Tom Berg gets in as Reviewer, through Product Team.')).toBeVisible();
  await page.getByRole('button', { name: 'Developers' }).click();
  await expect(page.getByText('Tom Berg gets in as Reviewer, through Product Team.')).toBeVisible();
  await shoot(page, out, '05-roles');
  expect((await sessionOf(admin, dashboard)) as object).toMatchObject({ username: 'priya' });
  expect((await people(admin, dashboard)).map(({ username }) => username)).toEqual(['priya', 'tom']);
  await page.getByRole('button', { name: 'Turn on the company login' }).click();
  await expect(page.getByText('Enter your password.')).toBeVisible();
  await expect(page.getByLabel('Your dashboard password')).toBeFocused();
  await page.getByLabel('Your dashboard password').fill('not the password');
  await page.getByRole('button', { name: 'Turn on the company login' }).click();
  await expect(page.getByText('Wrong password.')).toBeVisible();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByText('The company login is on')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: /^Company login/ })).toContainText('On');

  // The secret is in no answer of the server
  const settings = await as(admin, dashboard, 'GET', '/api/auth/sso/settings');
  expect(JSON.parse(settings.body)).toMatchObject({ isOn: true, settings: { issuer: company.issuer, clientId: 'spec-workflow' } });
  expect(settings.body).not.toContain(SECRET);

  // The sign-in page, and a deep link that survives the way there and back
  const tom = await open(browser, dashboard, net);
  await tom.page.goto('/specs/gift-cards/requirements');
  await expect(tom.page.getByRole('link', { name: 'Continue with Acme login' })).toBeFocused();
  await shoot(tom.page, out, '06-sign-in');
  await tom.page.keyboard.press('Enter');
  await signInAtKeycloak(tom.page, 'tom', 'not the password');
  await expect(tom.page.getByText('Invalid username or password.').first()).toBeVisible();
  await signInAtKeycloak(tom.page, 'tom');
  await expect(tom.page).toHaveURL(`${URL_}/specs/gift-cards/requirements`);
  await expect(tom.page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  await expect(tom.page.getByRole('button', { name: 'Edit' })).toBeVisible();

  const nora = await enter(browser, dashboard, net, 'nora');
  await expect(nora.page.getByRole('button', { name: 'Nora Lind, Admin. Account menu' })).toBeVisible();
  const lena = await enter(browser, dashboard, net, 'lena');
  await expect(lena.page.getByRole('button', { name: 'Lena Novak, Viewer. Account menu' })).toBeVisible();
  const eve = await enter(browser, dashboard, net, 'eve');
  await expect(eve.page.getByRole('alert')).toHaveText('You have no access to this dashboard. Ask an admin.');
  await shoot(eve.page, out, '07-no-access');
  expect(await sessionOf(eve, dashboard)).toBe(401);

  // The same name and email address, and still two people with two roles
  expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer', method: 'sso', username: 'sso:tom' });
  expect(await sessionOf(local, dashboard)).toMatchObject({ role: 'viewer', method: 'local', username: 'tom' });
  expect((await signIn(dashboard, COMPANY_PASSWORD, {}, 'sso:tom')).status).toBe(401);
  await page.goto('/settings/people');
  for (const [name, way] of [['Nora Lind', 'Acme login'], ['Lena Novak', 'Acme login'], ['Priya Shah', 'Password']] as const) await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText(way);
  await expect(page.getByRole('row', { name: /Tom Berg/ })).toHaveCount(2);
  await expect(page.getByText('Eve Stone')).toHaveCount(0);
  // The groups decide, so there is nothing to choose
  await expect(page.getByLabel('Role of Nora Lind')).toHaveCount(0);
  expect((await as(admin, dashboard, 'PUT', `/api/auth/people/${await idOf(admin, dashboard, 'sso:lena')}`, { role: 'admin', password: PASSWORD })).status).toBe(409);
  await shoot(page, out, '08-people');

  // Every route, as people of the company and with their tokens
  const origin = { origin: dashboard.url };
  const visitors: Visitors = { nobody: { headers: origin } };
  for (const [role, member, username] of [['admin', nora, 'nora'], ['reviewer', tom, 'tom'], ['viewer', lena, 'lena']] as const) {
    visitors[role] = { role, headers: { ...(await member.headers()), ...origin } };
    if (role !== 'viewer') visitors[`token of ${role}`] = { role, headers: { ...origin, authorization: `Bearer ${await createToken(member, username, 'agent')}` } };
  }
  const { matrix, wrong } = await askEverything(dashboard.url, visitors, admin.projectId, true);
  await writeFile(out('matrix.json'), JSON.stringify(matrix, null, 1));
  expect(wrong).toEqual([]);
  // The one who signed in decides under the own name
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await tom.page.goto(`/reviews/${id}`);
  await tom.page.getByRole('button', { name: 'Approve' }).click();
  await expect.poll(async () => (await dashboard.approval('shop', 'order-tracking')).status).toBe('approved');
  expect(inDatabase(dashboard, (db) => db.prepare("SELECT person FROM review WHERE action = 'approved'").all())).toEqual([{ person: 'Tom Berg' }]);

  const audit = await readFile(join(dashboard.home, 'audit.log'), 'utf8');
  expect(audit).toMatch(/"person":"sso:tom","action":"GET \/api\/auth\/callback\/sso"/);
  expect(audit).toMatch(/"action":"GET \/api\/auth\/callback\/sso".*"about":"sign-in: no-access"/);
  for (const hidden of [SECRET, PASSWORD, COMPANY_PASSWORD, 'code=', 'state=']) expect(audit + dashboard.log).not.toContain(hidden);
});

test('a new group, a removed person and a changed mapping count in open tabs and for agents', async ({ dashboard, browser, net, company }) => {
  test.setTimeout(240_000);
  const admin = await openAdmin(browser, dashboard, net);
  await setUp(admin, company);
  const tom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(tom.page)).toBeVisible();
  const agent = await connect(dashboard.url, await createToken(tom, 'tom', 'Agent of Tom'));
  const guide = { name: 'spec-workflow-guide', arguments: { projectPath: join(dashboard.root, 'shop') } };
  expect((await agent.callTool(guide)).isError).toBeFalsy();

  // The groups are read at each sign-in. The open tab and the agent follow the newest one.
  await company.setGroups('tom', ['Developers']);
  expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer' });
  const again = await enter(browser, dashboard, net, 'tom');
  await expect(again.page.getByRole('button', { name: 'Tom Berg, Viewer. Account menu' })).toBeVisible();
  await expect(tom.page.getByRole('button', { name: 'Tom Berg, Viewer. Account menu' })).toBeVisible();
  await expect(agent.callTool(guide)).rejects.toThrow(/403|viewer/);
  // Somebody who has left all groups loses everything at the next sign-in
  await company.setGroups('tom', ['Canteen']);
  const refused = await enter(browser, dashboard, net, 'tom');
  await expect(refused.page.getByRole('alert')).toContainText('You have no access');
  await expect(tom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await sessionOf(again, dashboard)).toBe(401);
  await expect(agent.callTool(guide)).rejects.toThrow(/403|paused/);
  await admin.page.goto('/settings/people');
  await expect(admin.page.getByRole('row', { name: /Tom Berg/ })).toContainText('In no group with a role');

  // Another role for the group counts at once, without a new sign-in
  await company.setGroups('tom', ['Product Team']);
  await refused.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await expect(refused.page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
  expect((await agent.callTool(guide)).isError).toBeFalsy();
  await admin.page.goto('/settings/login/company');
  await admin.page.getByRole('combobox', { name: 'Role for Product Team' }).selectOption('Viewer');
  await admin.page.getByLabel('Your dashboard password').fill(PASSWORD);
  await admin.page.getByRole('button', { name: 'Save' }).click();
  await expect(refused.page.getByRole('button', { name: 'Tom Berg, Viewer. Account menu' })).toBeVisible();
  await expect(agent.callTool(guide)).rejects.toThrow(/403|viewer/);

  // Removed, and not back by just signing in again
  await admin.page.goto('/settings/people');
  await admin.page.getByRole('button', { name: 'Actions for Tom Berg' }).click();
  await admin.page.getByRole('menuitem', { name: 'Remove' }).click();
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(refused.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(agent.callTool(guide)).rejects.toThrow(/401|needs a token/);
  await refused.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await expect(refused.page.getByRole('alert')).toContainText('You have no access');
  await expect(admin.page.getByRole('row', { name: /Tom Berg/ })).toContainText('Removed. Cannot come back');
  // Not with a session alone either, and not when two admins remove the same person
  const tomId = await idOf(admin, dashboard, 'sso:tom');
  expect((await as(admin, dashboard, 'POST', `/api/auth/people/${tomId}/allow`, {})).status).toBe(401);
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${tomId}`, { password: PASSWORD })).status).toBe(410);
  expect((await people(admin, dashboard)).find(({ id }) => id === tomId)).toMatchObject({ role: 'blocked' });
  await admin.page.getByRole('button', { name: 'Actions for Tom Berg' }).click();
  await admin.page.getByRole('menuitem', { name: 'Allow again' }).click();
  await admin.page.getByLabel('Your dashboard password').fill(PASSWORD);
  await admin.page.getByRole('dialog').getByRole('button', { name: 'Allow again' }).click();
  await expect(admin.page.getByRole('row', { name: /Tom Berg/ })).toHaveCount(0);
  await refused.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await expect(refused.page.getByRole('button', { name: 'Tom Berg, Viewer. Account menu' })).toBeVisible();
  await agent.close();
});

test('sessions end after 12 hours, and tokens pause after 7 days', async ({ dashboard, browser, net, company }) => {
  const admin = await openAdmin(browser, dashboard, net);
  await setUp(admin, company);
  const tom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(tom.page)).toBeVisible();
  const token = await createToken(tom, 'tom', 'Agent of Tom');
  const ask = async () => {
    const { status, body } = await call(dashboard.url, 'POST', '/mcp', { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    return status === 200 ? 'works' : body;
  };
  const { id } = (await sessionOf(tom, dashboard)) as { id: string };
  const [session] = inDatabase(dashboard, (db) => db.prepare('SELECT id, createdAt, expiresAt FROM session WHERE userId = ?').all(id)) as { id: string; createdAt: string; expiresAt: string }[];
  expect(Math.abs(Date.parse(session!.expiresAt) - Date.parse(session!.createdAt) - 12 * HOUR)).toBeLessThan(2_000);
  const cookie = (await tom.context.cookies(URL_)).find(({ name }) => /^__Host-swm-\d+$/.test(name))!;
  expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Strict' });
  expect(Math.abs(cookie.expires * 1000 - Date.parse(session!.expiresAt))).toBeLessThan(5_000);
  // Nobody can wait half a day, so the time moves in the database
  const age = (ms: number) => inDatabase(dashboard, (db) => db.prepare('UPDATE session SET expiresAt = ? WHERE id = ?').run(new Date(Date.parse(session!.expiresAt) - ms).toISOString(), session!.id));
  age(12 * HOUR - 60_000);
  expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer' });
  // Using it does not make it longer
  expect(inDatabase(dashboard, (db) => db.prepare('SELECT expiresAt FROM session WHERE id = ?').get(session!.id))).toEqual({ expiresAt: new Date(Date.parse(session!.expiresAt) - 12 * HOUR + 60_000).toISOString() });
  age(12 * HOUR + 1000);
  expect(await sessionOf(tom, dashboard)).toBe(401);
  await tom.page.reload();
  await expect(tom.page.getByRole('link', { name: 'Continue with Acme login' })).toBeVisible();

  const lastSignIn = (ms: number) => inDatabase(dashboard, (db) => db.prepare('UPDATE user SET lastSignInAt = ? WHERE id = ?').run(new Date(Date.now() - ms).toISOString(), id));
  lastSignIn(7 * 24 * HOUR - 60_000);
  expect(await ask()).toBe('works');
  lastSignIn(7 * 24 * HOUR + 1000);
  expect(await ask()).toContain('This token is paused.');
  await admin.page.goto('/settings/tokens');
  await expect(admin.page.getByText('Paused until Tom Berg signs in again')).toBeVisible();
  await tom.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await expect(accountMenu(tom.page)).toBeVisible();
  expect(await ask()).toBe('works');
  // Local people are not affected
  inDatabase(dashboard, (db) => db.exec("UPDATE user SET lastSignInAt = '2026-01-01T00:00:00.000Z' WHERE username = 'priya'"));
  expect(await sessionOf(admin, dashboard)).toMatchObject({ role: 'admin' });
});

test('another provider unlinks everybody, and turning it off removes nobody', async ({ dashboard, browser, net, company, keycloak }) => {
  test.setTimeout(180_000);
  const admin = await openAdmin(browser, dashboard, net);
  const other = await keycloak.addCompany(`other-${company.realm}`, REDIRECT, ['Product Team'], [{ username: 'tom', name: 'Tom Berg', email: 'tom@acme.example', groups: ['Product Team'] }], COMPANY_PASSWORD);
  const next = { kind: 'keycloak', issuer: other.issuer, clientId: 'spec-workflow', name: 'Acme login', claim: 'groups' };
  await setUp(admin, company);
  const tom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(tom.page)).toBeVisible();
  const token = await createToken(tom, 'tom', 'Agent of Tom');
  const mcp = async () => (await call(dashboard.url, 'POST', '/mcp', { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).status;
  expect(await mcp()).toBe(200);

  // The secret of the old one does not go to a new address by itself
  const { page } = admin;
  await page.goto('/settings/login/company');
  await page.getByRole('button', { name: 'Connection' }).click();
  await expect(page.getByLabel('Client secret')).toHaveAttribute('placeholder', 'Saved. Type to replace.');
  await page.getByLabel('Address of the provider (issuer)').fill(other.issuer);
  await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
  const stolen = await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { ...next, password: PASSWORD });
  expect([stolen.status, stolen.body]).toEqual([400, '{"error":"Enter the client secret."}']);
  // And a session alone cannot lead the people of this login somewhere else
  expect((await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { ...next, secret: SECRET })).status).toBe(401);
  await page.getByLabel('Client secret').fill(SECRET);
  await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await testConnection(page);
  await page.getByLabel('Your dashboard password').filter({ visible: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(tom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await mcp()).toBe(403);
  const newTom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(newTom.page)).toBeVisible();
  const all = (await people(admin, dashboard)).filter(({ name }) => name === 'Tom Berg');
  expect(all.map(({ isOld }) => isOld).sort()).toEqual([false, true]);
  expect(new Set(all.map(({ username }) => username)).size).toBe(2);
  expect(await mcp()).toBe(403);
  await page.goto('/settings/people');
  await expect(page.getByRole('row', { name: /Earlier company login/ })).toBeVisible();

  // Off: signed out and paused, and the same person again afterwards
  await page.goto('/settings/login/company');
  await page.getByRole('button', { name: 'Turn off' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Nobody is removed.');
  await dialog.getByLabel('Your dashboard password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await expect(newTom.page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(newTom.page.getByRole('link', { name: /Continue with/ })).toHaveCount(0);
  expect((await call(dashboard.url, 'GET', '/api/auth/sso', { host: NAME })).status).toBe(409);
  const { id } = all.find(({ isOld }) => !isOld)!;
  await page.goto('/settings/login/company');
  await pressTest(page);
  await page.getByRole('button', { name: 'Next: roles' }).click();
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Turn on the company login' }).click();
  await expect(page.getByText('The company login is on')).toBeVisible();
  await newTom.page.goto('/');
  await newTom.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await expect(accountMenu(newTom.page)).toBeVisible();
  expect(await sessionOf(newTom, dashboard)).toMatchObject({ id });
  await other.remove();
});

test('the provider is down, its secret changes, and people still get in with a password', async ({ dashboard, browser, net, company, keycloak }, testInfo) => {
  const admin = await openAdmin(browser, dashboard, net);
  await setUp(admin, company);
  const tom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(tom.page)).toBeVisible();
  const visitor = await open(browser, dashboard, net);
  await visitor.page.goto('/');

  await company.setSecret('another secret');
  await visitor.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await signInAtKeycloak(visitor.page, 'lena');
  await expect(visitor.page.getByRole('alert')).toContainText('The client ID or the client secret is wrong.');
  expect(dashboard.log).toMatch(/Company login: The provider refused the code: (unauthorized|invalid)_client/);

  net.route(KEYCLOAK);
  // What the provider says about itself is remembered for a minute
  await dashboard.stop();
  await dashboard.start();
  try {
    expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer' });
    await visitor.page.goto('/');
    await visitor.page.getByRole('link', { name: 'Continue with Acme login' }).click();
    await expect(visitor.page.getByRole('alert')).toHaveText('The login of your company does not answer. Try again later.');
    await visitor.page.screenshot({ path: testInfo.outputPath('down.png') });
    await visitor.page.getByLabel('Dashboard username').fill('priya');
    await visitor.page.getByLabel('Dashboard password').fill(PASSWORD);
    await visitor.page.keyboard.press('Enter');
    await expect(visitor.page.getByRole('button', { name: 'Priya Shah, Admin. Account menu' })).toBeVisible();
  } finally {
    net.route(KEYCLOAK, keycloak.port);
  }
  expect(dashboard.log).not.toContain(SECRET);
});

test('whoever has no password here confirms with a new sign-in, once, and only as the same person', async ({ dashboard, browser, net, company }, testInfo) => {
  test.setTimeout(180_000);
  const admin = await openAdmin(browser, dashboard, net);
  await setUp(admin, company);
  const nora = await enter(browser, dashboard, net, 'nora');
  await expect(accountMenu(nora.page)).toBeVisible();
  await accept(browser, dashboard, (await invite(admin, 'Ben Ode', 'ben', 'Viewer')).replace(URL_, dashboard.url), 'the password of ben');
  const ben = await idOf(admin, dashboard, 'ben');

  // Without it, a session is not enough for anything that concerns an admin or outlives the session
  for (const [method, path, body] of [['PUT', `/api/auth/people/${ben}`, { role: 'admin' }], ['POST', '/api/auth/tokens', { name: 'agent' }], ['POST', '/api/auth/people', { name: 'Eve', username: 'eve', role: 'reviewer' }], ['POST', `/api/auth/people/${ben}/link`, {}], ['PUT', `/api/auth/people/${ben}`, { role: 'reviewer' }], ['DELETE', '/api/auth/sso/settings', {}], ['PUT', '/api/auth/sso/settings', { roles: [{ group: 'Canteen', role: 'admin' }] }], ['DELETE', `/api/auth/people/${await idOf(admin, dashboard, 'priya')}`, {}]] as const) {
    for (const proof of [{}, { password: PASSWORD }, { confirmation: 'x'.repeat(43) }]) expect((await as(nora, dashboard, method, path, { ...body, ...proof })).status, `${method} ${path}`).toBe(401);
  }

  // Keycloak still knows Nora, and asks all the same
  const { page } = nora;
  const codes: string[] = [];
  await page.addInitScript(() => {
    const { postMessage } = BroadcastChannel.prototype;
    BroadcastChannel.prototype.postMessage = function (data: unknown) {
      localStorage.setItem('seen', JSON.stringify(data));
      postMessage.call(this, data);
    };
  });
  await page.goto('/settings/people');
  await nora.context.addInitScript(() => {
    const { postMessage } = BroadcastChannel.prototype;
    BroadcastChannel.prototype.postMessage = function (data: unknown) {
      localStorage.setItem('seen', JSON.stringify(data));
      postMessage.call(this, data);
    };
  });
  await page.getByLabel('Role of Ben Ode').selectOption('Admin');
  const dialog = page.getByRole('dialog');
  await page.screenshot({ path: testInfo.outputPath('confirm-1.png') });
  await confirmAt(page, 'nora');
  await expect(dialog.getByText('Confirmed. You can go on within 5 minutes.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('confirm-2.png') });
  codes.push((JSON.parse(await page.evaluate(() => localStorage.getItem('seen')!)) as { confirmation: string }).confirmation);
  // Nobody else can use it
  expect((await as(admin, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', confirmation: codes[0] })).status).toBe(401);
  await dialog.getByRole('button', { name: 'Make admin' }).click();
  await expect(page.getByLabel('Role of Ben Ode')).toHaveValue('admin');
  expect((await as(nora, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', confirmation: codes[0] })).status).toBe(401);

  // Somebody else at the provider is somebody else here
  await nora.context.clearCookies({ domain: KEYCLOAK });
  await page.goto('/connect');
  await page.getByLabel('Name of the agent').fill('Claude Code');
  await confirmAt(page, 'tom');
  await expect(page.getByRole('alert')).toContainText('That was another account.');
  expect((await people(admin, dashboard)).map(({ username }) => username)).not.toContain('sso:tom');
  await nora.context.clearCookies({ domain: KEYCLOAK });
  await confirmAt(page, 'nora');
  // Somebody else with the same login cannot use the code of Nora
  const mine = (JSON.parse(await page.evaluate(() => localStorage.getItem('seen')!)) as { confirmation: string }).confirmation;
  const tom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(tom.page)).toBeVisible();
  expect((await as(tom, dashboard, 'POST', '/api/auth/tokens', { name: 'agent', confirmation: mine })).status).toBe(401);
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.locator('pre').first()).toContainText('Bearer swm_');

  // Another window of the same browser that did not ask learns nothing, and a link from another site starts nothing
  const elsewhere = await nora.context.newPage();
  await elsewhere.goto(`https://${KEYCLOAK}/realms/${company.realm}`);
  await elsewhere.evaluate((url) => location.assign(url), `${URL_}/api/auth/sso/confirm`);
  await expect(elsewhere.getByText('Sign in first.')).toBeVisible();

  // An admin of the company does not count as the last one
  const nora_ = await idOf(admin, dashboard, 'sso:nora');
  await as(admin, dashboard, 'PUT', `/api/auth/people/${ben}`, { role: 'viewer', password: PASSWORD });
  const me = await idOf(admin, dashboard, 'priya');
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${me}`, { password: PASSWORD })).status).toBe(409);
  expect((await as(admin, dashboard, 'PUT', `/api/auth/people/${me}`, { role: 'viewer', password: PASSWORD })).status).toBe(409);
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${nora_}`, { password: PASSWORD })).status).toBe(200);
  expect(await sessionOf(nora, dashboard)).toBe(401);
});

test('answers that are forged, old, repeated or for somebody else let nobody in', async ({ dashboard, browser, net, fake }, testInfo) => {
  test.setTimeout(120_000);
  const admin = await openAdmin(browser, dashboard, net);
  await setUpWith(admin, dashboard, { kind: 'keycloak', issuer: fake.issuer, claim: 'groups' }, [{ group: 'team', role: 'reviewer' }]);
  fake.claims = { sub: 'person-1', name: 'Tom Berg', groups: ['team'], azp: 'spec-workflow' };
  const now = Math.floor(Date.now() / 1000);
  const table: Record<string, string> = {};
  const attempt = async (name: string, change: () => void = () => undefined) => {
    const member = await open(browser, dashboard, net);
    change();
    await member.page.goto('/');
    await member.page.getByRole('link', { name: 'Continue with Acme login' }).click();
    await expect(member.page.getByRole('alert').or(accountMenu(member.page))).toBeVisible();
    const alert = member.page.getByRole('alert');
    table[name] = (await alert.count()) ? await alert.innerText() : 'signed in';
    expect(await sessionOf(member, dashboard).then((session) => typeof session === 'object'), name).toBe(table[name] === 'signed in');
    [fake.forge, fake.extra, fake.discovery] = [undefined, {}, {}];
    await member.context.close();
  };
  await attempt('as it should be');
  await attempt('signed by somebody else', () => (fake.forge = () => ({ key: strangeKey() })));
  await attempt('not signed', () => (fake.forge = () => ({ header: { alg: 'none' }, signature: '' })));
  await attempt('signed with the secret', () => (fake.forge = () => ({ header: { alg: 'HS256' } })));
  await attempt('for another program', () => (fake.forge = (claims) => ({ claims: { ...claims, aud: 'another-program' } })));
  await attempt('also for another program', () => (fake.forge = (claims) => ({ claims: { ...claims, aud: ['spec-workflow', 'another-program'] } })));
  await attempt('made for another program', () => (fake.forge = (claims) => ({ claims: { ...claims, azp: 'another-program' } })));
  await attempt('from another provider', () => (fake.forge = (claims) => ({ claims: { ...claims, iss: 'https://login.evil.example' } })));
  await attempt('expired', () => (fake.forge = (claims) => ({ claims: { ...claims, iat: now - 7200, exp: now - 3600 } })));
  await attempt('from another sign-in', () => (fake.forge = (claims) => ({ claims: { ...claims, nonce: 'of-another-sign-in' } })));
  await attempt('without a nonce', () => (fake.forge = (claims) => ({ claims: { ...claims, nonce: undefined } })));
  await attempt('nobody', () => (fake.forge = (claims) => ({ claims: { ...claims, sub: '' } })));
  await attempt('handed in by another provider', () => (fake.extra = { iss: 'https://login.evil.example' }));
  await attempt('groups that are no names', () => (fake.forge = (claims) => ({ claims: { ...claims, groups: [{ team: true }] } })));
  await attempt('again as it should be');
  await writeFile(testInfo.outputPath('answers.json'), JSON.stringify(table, null, 1));
  const { 'as it should be': first, 'again as it should be': last, ...others } = table;
  expect([first, last]).toEqual(['signed in', 'signed in']);
  expect(new Set(Object.values(others).map((text) => text.slice(0, 33)))).toEqual(new Set(['The sign-in could not be checked,']));

  // The address that a browser comes back to, used again and in another browser
  const start = async () => {
    const reply = await call(dashboard.url, 'GET', '/api/auth/sso?to=/.//evil.example/x', { host: NAME });
    const cookie = (reply.headers['set-cookie'] as string[])[0]!;
    expect(cookie).toMatch(/^__Host-swm-\d+-sso=[\w.-]+; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    const asked = new URL(reply.headers.location as string);
    expect(asked.searchParams.get('code_challenge_method')).toBe('S256');
    const back = await call(fake.issuer.replace(/.*/, `http://127.0.0.1:${fake.port}`), 'GET', asked.pathname + asked.search);
    return { cookie: cookie.split(';')[0]!, path: (back.headers.location as string).replace(URL_, '') };
  };
  const finish = (path: string, cookie?: string) => call(dashboard.url, 'GET', path, { host: NAME, ...(cookie && { cookie }) });
  const landing = ({ headers }: { headers: Record<string, unknown> }) => headers.location;
  for (const to of ['//', '//evil.example', '/%5Cevil.example', '/%09/evil.example', 'https://evil.example']) expect((await call(dashboard.url, 'GET', `/api/auth/sso?to=${to}`, { host: NAME })).status, to).toBe(400);
  const mine = await start();
  const theirs = await start();
  // Somebody sends a link that would sign in the victim as the attacker, or the other way round
  expect(landing(await finish(mine.path))).toBe('/sign-in#expired');
  expect(landing(await finish(mine.path, theirs.cookie))).toBe('/sign-in#expired');
  expect(landing(await finish(mine.path, `${mine.cookie}x`))).toBe('/sign-in#expired');
  const done = await finish(mine.path, mine.cookie);
  expect(landing(done)).toBe('/evil.example/x');
  expect((done.headers['set-cookie'] as string[]).some((cookie) => /^__Host-swm-\d+=.*SameSite=Strict/.test(cookie))).toBe(true);
  expect(landing(await finish(mine.path, mine.cookie))).toBe('/sign-in#expired');
  expect(landing(await finish(theirs.path.replace(/code=[^&]+/, 'code=guessed'), theirs.cookie))).toBe('/sign-in#failed');
  const cancelled = await start();
  expect(landing(await finish(`/api/auth/callback/sso?error=access_denied&${cancelled.path.split('?')[1]!.replace(/code=[^&]+&?/, '')}`, cancelled.cookie))).toBe('/sign-in#cancelled');
  // Somebody who guesses codes all day does not use up what the provider allows
  const before = fake.exchanges;
  const guesses = [];
  for (let i = 0; i < 110; i++) {
    const { path, cookie } = await start();
    guesses.push(landing(await finish(path.replace(/code=[^&]+/, 'code=guessed'), cookie)));
  }
  expect(fake.exchanges - before).toBeLessThanOrEqual(100);
  expect(guesses.at(-1)).toBe('/sign-in#down');
  expect(dashboard.log.match(/More than 100 sign-ins/g)).toHaveLength(1);
  // None of it is written down
  const audit = await readFile(join(dashboard.home, 'audit.log'), 'utf8');
  for (const hidden of [SECRET, new URLSearchParams(mine.path.split('?')[1]).get('code')!, mine.cookie.split('=')[1]!]) expect(audit + dashboard.log).not.toContain(hidden);
});

/** From the documentation of each provider. Nobody has tried this with the real ones. */
test.describe('imitation of', () => {
  const at = (issuer: string) => test.use({ issuer });
  const visit = async (browser: Browser, dashboard: Dashboard, net: Network) => {
    const member = await open(browser, dashboard, net);
    await member.page.goto('/');
    await member.page.getByRole('link', { name: 'Continue with Acme login' }).click();
    await expect(member.page.getByRole('alert').or(accountMenu(member.page))).toBeVisible();
    return member;
  };

  test.describe('Entra ID', () => {
    at(TENANT);
    test('app roles, groups, and too many groups', async ({ dashboard, browser, net, fake }) => {
      const admin = await openAdmin(browser, dashboard, net);
      await setUpWith(admin, dashboard, { kind: 'entra', issuer: TENANT, claim: 'roles' }, [{ group: 'Spec.Reviewer', role: 'reviewer' }]);
      const person = {
        ver: '2.0', tid: '11111111-2222-3333-4444-555555555555', oid: 'aaaaaaaa-0000-0000-0000-000000000001', sub: 'AAAAAAAAAAAAAAAAAAAAAIkzqFVrSaSaFHy782bbtaQ', name: 'Tom Berg', preferred_username: 'tom@acme.example', email: 'tom@acme.example', rh: '0.x', uti: 'x', aio: 'x',
      };
      fake.claims = { ...person, roles: ['Spec.Reviewer'] };
      const tom = await visit(browser, dashboard, net);
      expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer', username: 'sso:tom@acme.example' });
      expect(fake.asked.at(-1)!.get('scope')).toBe('openid profile email');
      // "sub" belongs to one app registration, "oid" to the person
      fake.claims = { ...person, sub: 'of-another-app-registration', roles: ['Spec.Reviewer'] };
      const again = await visit(browser, dashboard, net);
      expect(await sessionOf(again, dashboard)).toMatchObject({ id: ((await sessionOf(tom, dashboard)) as { id: string }).id });
      // No role assigned: the claim is missing
      fake.claims = { ...person, oid: 'aaaaaaaa-0000-0000-0000-000000000002' };
      await expect((await visit(browser, dashboard, net)).page.getByRole('alert')).toContainText('You have no access');

      // The same address as another kind would give everybody a new ID, also those who were removed
      const asAnother = await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { kind: 'keycloak', issuer: TENANT, claim: 'roles', clientId: 'spec-workflow', name: 'Acme login', secret: SECRET });
      expect(asAnother.status).toBe(409);
      expect((await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { kind: 'keycloak', issuer: `${TENANT}/`, claim: 'roles', clientId: 'spec-workflow', name: 'Acme login', secret: SECRET, password: PASSWORD })).status).toBe(409);
      // Also before anybody has signed in: the address says which kind it is
      inDatabase(dashboard, (db) => db.exec("DELETE FROM user WHERE method = 'sso'"));
      expect((await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { kind: 'okta', issuer: TENANT, claim: 'roles', clientId: 'spec-workflow', name: 'Acme login', secret: SECRET })).status).toBe(409);
      fake.claims = { ...person, roles: ['Spec.Reviewer'] };
      const tomAgain = await visit(browser, dashboard, net);
      const group = '0bbe91cc-b69e-414d-85a6-a043d6752215';
      await setUpWith(admin, dashboard, { kind: 'entra', issuer: TENANT, claim: 'groups' }, [{ group, role: 'viewer' }]);
      // What another claim said does not count for the new groups, also not with the next change
      expect(await sessionOf(tomAgain, dashboard)).toBe(401);
      expect((await as(admin, dashboard, 'PUT', '/api/auth/sso/settings', { roles: [{ group, role: 'viewer' }, { group: 'Spec.Reviewer', role: 'admin' }], password: PASSWORD })).status).toBe(200);
      expect((await people(admin, dashboard)).filter(({ method }) => method === 'sso').map(({ role }) => role)).toEqual(['none']);
      fake.claims = { ...person, groups: [group, '48931dac-3736-45e7-83e8-015e6dfd6f7c'] };
      expect(await sessionOf(await visit(browser, dashboard, net), dashboard)).toMatchObject({ role: 'viewer' });
      for (const overage of [{ _claim_names: { groups: 'src1' }, _claim_sources: { src1: { endpoint: 'https://graph.microsoft.com/v1.0/users/x/getMemberObjects' } } }, { hasgroups: true }]) {
        fake.claims = { ...person, ...overage };
        await expect((await visit(browser, dashboard, net)).page.getByRole('alert')).toContainText('You are in so many groups that Microsoft leaves them out.');
      }

      // "auth_time" comes only after somebody has added it to the app registration
      fake.claims = { ...person, groups: [group] };
      const { page } = admin;
      const tryIt = async () => {
        await page.goto('/settings/login/company');
        const popup = page.waitForEvent('popup');
        await page.getByRole('button', { name: 'Sign in to try' }).click();
        await popup;
        await expect(page.getByText('Tom Berg gets in as Viewer')).toBeVisible();
      };
      await tryIt();
      await expect(page.getByText('The provider does not prove a new sign-in')).toBeVisible();
      fake.claims = { ...fake.claims, auth_time: Math.floor(Date.now() / 1000) };
      await tryIt();
      await expect(page.getByText('The provider does not prove a new sign-in')).toHaveCount(0);
      expect(Object.fromEntries(fake.asked.at(-1)!)).toMatchObject({ prompt: 'login', max_age: '0' });
    });
  });

  test.describe('Okta', () => {
    at(`https://${OKTA}`);
    test('groups need their scope, and an old sign-in confirms nothing', async ({ dashboard, browser, net, fake }) => {
      const admin = await openAdmin(browser, dashboard, net);
      fake.discovery = { scopes_supported: ['openid', 'email', 'profile', 'address', 'phone', 'offline_access', 'groups'], code_challenge_methods_supported: ['S256'] };
      await setUpWith(admin, dashboard, { kind: 'okta', issuer: fake.issuer, claim: 'groups' }, [{ group: 'Product Team', role: 'reviewer' }]);
      const now = Math.floor(Date.now() / 1000);
      fake.claims = { ver: 1, jti: 'ID.x', amr: ['pwd', 'mfa'], idp: '00o1', sub: '00uid4BxXw6I6TV4m0g3', name: 'Tom Berg', preferred_username: 'tom@acme.example', email: 'tom@acme.example', auth_time: now - 3600, at_hash: 'x', groups: ['Everyone', 'Product Team'] };
      const tom = await visit(browser, dashboard, net);
      expect(await sessionOf(tom, dashboard)).toMatchObject({ role: 'reviewer' });
      expect(fake.asked.at(-1)!.get('scope')).toBe('openid profile email groups');

      // The provider answers without asking Tom again
      await tom.page.goto('/connect');
      await tom.page.getByLabel('Name of the agent').fill('Claude Code');
      await tom.page.getByRole('button', { name: 'Confirm with Acme login' }).click();
      await expect(tom.page.getByRole('alert')).toContainText('The provider did not prove that you signed in just now.');
      await expect(tom.page.getByRole('button', { name: 'Create token' })).toBeDisabled();
      fake.claims = { ...fake.claims, auth_time: now + 3600 };
      const second = tom.page.waitForEvent('popup');
      await tom.page.getByRole('button', { name: 'Confirm with Acme login' }).click();
      await (await second).waitForEvent('close');
      await expect(tom.page.getByRole('button', { name: 'Create token' })).toBeDisabled();
      fake.claims = { ...fake.claims, auth_time: Math.floor(Date.now() / 1000) };
      await tom.page.getByRole('button', { name: 'Confirm with Acme login' }).click();
      await tom.page.getByRole('button', { name: 'Create token' }).click();
      await expect(tom.page.locator('pre').first()).toContainText('Bearer swm_');
    });
  });

  test.describe('Google', () => {
    at(`https://${GOOGLE}`);
    test('people of the domain wait until an admin chooses a role', async ({ dashboard, browser, net, fake }, testInfo) => {
      const admin = await openAdmin(browser, dashboard, net);
      const { page } = admin;
      await fillConnection(page, { provider: 'Google Workspace' });
      await page.getByLabel('Domain of your company').fill('Acme.example');
      await shoot(page, (name) => testInfo.outputPath(name), 'google');
      await testConnection(page);
      await page.getByLabel('Your dashboard password').fill(PASSWORD);
      await page.getByRole('button', { name: 'Turn on the company login' }).click();
      await expect(page.getByText('The company login is on')).toBeVisible();

      const person = { iss: 'https://accounts.google.com', azp: 'spec-workflow', sub: '10769150350006150715113082367', at_hash: 'x', hd: 'acme.example', email: 'tom@acme.example', email_verified: true, name: 'Tom Berg', picture: 'https://lh3.googleusercontent.com/x' };
      for (const stranger of [{ ...person, sub: '2', hd: undefined }, { ...person, sub: '3', hd: 'evil.example' }]) {
        fake.claims = stranger;
        await expect((await visit(browser, dashboard, net)).page.getByRole('alert')).toContainText('You have no access');
      }
      fake.claims = person;
      const tom = await visit(browser, dashboard, net);
      await expect(tom.page.getByRole('alert')).toHaveText('An admin has to choose a role for you first. Then sign in again.');
      expect(await sessionOf(tom, dashboard)).toBe(401);
      await page.goto('/settings/people');
      await expect(page.getByRole('row', { name: /Tom Berg/ })).toContainText('Waits for a role');
      await expect(page.getByRole('row')).toHaveCount(3);
      await page.screenshot({ path: testInfo.outputPath('waiting.png') });
      // A session alone lets nobody in, not even as a viewer
      expect((await as(admin, dashboard, 'PUT', `/api/auth/people/${await idOf(admin, dashboard, 'sso:tom@acme.example')}`, { role: 'viewer' })).status).toBe(401);
      await page.getByLabel('Role of Tom Berg').selectOption('Reviewer');
      await page.getByRole('dialog').getByLabel('Your dashboard password').fill(PASSWORD);
      await page.getByRole('dialog').getByRole('button', { name: 'Change role' }).click();
      await expect(page.getByText('New role of Tom Berg: Reviewer')).toBeVisible();
      fake.claims = { ...person, iss: 'accounts.google.com' }; // Google documents both
      await tom.page.getByRole('link', { name: 'Continue with Acme login' }).click();
      await expect(tom.page.getByRole('button', { name: 'Tom Berg, Reviewer. Account menu' })).toBeVisible();
      expect(Object.fromEntries(fake.asked.at(-1)!)).toMatchObject({ hd: 'acme.example', scope: 'openid profile email' });

      // Google never asks again, and says when somebody signed in only to some programs
      await tom.page.goto('/connect');
      await tom.page.getByRole('button', { name: 'Confirm with Acme login' }).click();
      await expect(tom.page.getByRole('alert')).toContainText('The provider did not prove that you signed in just now.');
      expect(fake.asked.at(-1)!.get('prompt')).toBe('select_account');
      expect(fake.asked.at(-1)!.has('max_age')).toBe(false);

      // Another domain is another company
      await setUpWith(admin, dashboard, { kind: 'google', issuer: fake.issuer, domain: 'other.example' }, []);
      expect(await sessionOf(tom, dashboard)).toBe(401);
      expect((await people(admin, dashboard)).find(({ name }) => name === 'Tom Berg')).toMatchObject({ isOld: true });
    });
  });
});

test('a new public name says what to do, and the same people get in again', async ({ dashboard, browser, net, company }, testInfo) => {
  const admin = await openAdmin(browser, dashboard, net);
  await setUp(admin, company);
  const tom = await enter(browser, dashboard, net, 'tom');
  await expect(accountMenu(tom.page)).toBeVisible();
  const { id } = (await sessionOf(tom, dashboard)) as { id: string };
  await dashboard.stop();
  dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS = NEW_NAME;
  await dashboard.start();
  expect(dashboard.log).toContain(`Nobody can sign in with the company login, because ${NAME}`);
  net.route(NEW_NAME, Number(new URL(dashboard.url).port));
  await company.setRedirect(`https://${NEW_NAME}/api/auth/callback/sso`);

  const { page } = await openBrowser(browser, dashboard, PASSWORD, { url: `https://${NEW_NAME}`, proxy: net.proxy });
  await page.goto('/');
  await page.getByLabel('Dashboard username').fill('priya');
  await page.getByLabel('Dashboard password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(accountMenu(page)).toBeVisible();
  await page.goto('/settings/login/company');
  await expect(page.getByText(`The company login still leads to ${URL_}`)).toBeVisible();
  await expect(page.getByText(`https://${NEW_NAME}/api/auth/callback/sso`)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('moved.png') });
  await testConnection(page);
  await expect(page.getByRole('textbox', { name: 'Group 2' })).toHaveValue('Product Team');
  await page.getByLabel('Your dashboard password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved. New roles count at once.')).toBeVisible();
  const again = await openBrowser(browser, dashboard, '', { url: `https://${NEW_NAME}`, proxy: net.proxy });
  await again.page.goto('/');
  await again.page.getByRole('link', { name: 'Continue with Acme login' }).click();
  await signInAtKeycloak(again.page, 'tom');
  await expect(accountMenu(again.page)).toBeVisible();
  expect(await sessionOf(again, dashboard)).toMatchObject({ id });
});

test('with another public name, nobody is sent to the old one, and the login can be turned off without its provider', async ({ dashboard, browser, net, company, keycloak }, testInfo) => {
  const admin = await openAdmin(browser, dashboard, net);
  await setUp(admin, company);
  await dashboard.stop();
  dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS = NEW_NAME;
  await dashboard.start();
  net.route(NEW_NAME, Number(new URL(dashboard.url).port));
  net.route(KEYCLOAK);
  try {
    const moved = 'The dashboard has a new address, so nobody can sign in with the company login now.';
    const direct = await call(dashboard.url, 'GET', '/api/auth/sso', { host: NEW_NAME });
    expect([direct.status, direct.headers.location, direct.headers['set-cookie']]).toEqual([303, '/sign-in#moved', undefined]);
    const { page } = await openBrowser(browser, dashboard, PASSWORD, { url: `https://${NEW_NAME}`, proxy: net.proxy });
    await page.goto('/');
    await expect(page.getByText(moved)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continue with Acme login' })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('sign-in-moved.png') });
    await page.getByLabel('Dashboard username').fill('priya');
    await page.getByLabel('Dashboard password').fill(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(accountMenu(page)).toBeVisible();
    await page.goto('/settings/login/company');
    await expect(page.getByText('Replace the old redirect URI at the provider with the new one.')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('settings-moved.png') });
    await page.getByRole('button', { name: 'Turn off' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Your dashboard password').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(page.getByText('The company login is off')).toBeVisible();
  } finally {
    net.route(KEYCLOAK, keycloak.port);
  }
});

test('the company login counts for a password change that is under way', async ({ dashboard, browser, net, fake }) => {
  const admin = await openAdmin(browser, dashboard, net);
  await setUpWith(admin, dashboard, { kind: 'keycloak', issuer: fake.issuer, claim: 'groups' }, [{ group: 'team', role: 'reviewer' }]);
  fake.claims = { sub: 'person-1', name: 'Tom Berg', groups: ['team'], azp: 'spec-workflow' };
  const ask = (method: string, path: string, cookie: string, body?: object) => call(dashboard.url, method, path, { host: NAME, origin: URL_, cookie }, body);
  const start = async (cookie: string) => {
    const started = await ask('GET', '/api/auth/sso?to=/', cookie);
    const asked = new URL(started.headers.location as string);
    const back = await call(`http://127.0.0.1:${fake.port}`, 'GET', asked.pathname + asked.search);
    return () => ask('GET', (back.headers.location as string).replace(URL_, ''), (started.headers['set-cookie'] as string[])[0]!.split(';')[0]!);
  };
  let password = PASSWORD;
  const change = async (cookie: string) => {
    const changed = await ask('POST', '/api/auth/password', cookie, { current: password, password: (password += '!') });
    expect(changed.status, changed.body).toBe(200);
    return cookieOf(changed);
  };
  // The browser does not have the answers yet when somebody else starts to sign in, or comes back
  const orders: Record<string, (before: string) => Promise<[after: string, finish: () => Promise<Reply>]>> = {
    'the login starts first': async (before) => {
      const finish = await start(before);
      return [await change(before), finish];
    },
    'the change is first': async (before) => [await change(before), await start(before)],
    'two changes': async (before) => {
      const finish = await start(before);
      return [await change(await change(before)), finish];
    },
  };
  for (const [order, run] of Object.entries(orders)) {
    const [after, finish] = await run(cookieOf(await ask('POST', '/api/auth/sign-in', '', { method: 'local', username: 'priya', password })));
    expect((await ask('GET', '/api/auth/session', after)).status, order).toBe(200);
    const finished = await finish();
    expect(finished.headers.location, order).toBe('/');
    expect(JSON.parse((await ask('GET', '/api/auth/session', cookieOf(finished))).body), order).toMatchObject({ name: 'Tom Berg' });
    expect.soft((await ask('GET', '/api/auth/session', after)).status, order).toBe(401);
  }
});

test('before the company login is on, a session alone cannot test a provider', async ({ dashboard, browser, net, fake }) => {
  const admin = await openAdmin(browser, dashboard, net);
  const connection = { kind: 'keycloak', issuer: fake.issuer, claim: 'groups', clientId: 'spec-workflow', name: 'Acme login', secret: SECRET };
  const ask = async (proof: object) => (await as(admin, dashboard, 'POST', '/api/auth/sso/settings/test', { ...connection, ...proof })).status;
  expect([await ask({}), await ask({ password: 'not the password' })]).toEqual([401, 401]);
  expect(fake.discoveries).toBe(0);
  const { page } = admin;
  await fillConnection(page, { issuer: fake.issuer });
  await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled();
  await testConnection(page);
  expect(fake.discoveries).toBe(1);
});

test('a removed person stays out after a detour over another provider, also as another kind', async ({ dashboard, browser, net, fake, company }) => {
  test.setTimeout(120_000);
  const admin = await openAdmin(browser, dashboard, net);
  const roles = [{ group: 'team', role: 'reviewer' }];
  const first = { kind: 'okta', issuer: fake.issuer, claim: 'groups' };
  await setUpWith(admin, dashboard, first, roles);
  fake.claims = { sub: 'person-1 ', oid: 'object-1', name: 'Tom Berg', preferred_username: 'tom', groups: ['team'] };
  const signInAgain = async () => {
    const { page } = await open(browser, dashboard, net);
    await page.goto('/');
    await page.getByRole('link', { name: 'Continue with Acme login' }).click();
    return page;
  };
  await expect(accountMenu(await signInAgain())).toBeVisible();
  const tom = await idOf(admin, dashboard, 'sso:tom');
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${tom}`, {})).status).toBe(200);

  const isOut = async () => expect((await signInAgain()).getByRole('alert')).toContainText('You have no access');
  const detour = () => setUpWith(admin, dashboard, { kind: 'keycloak', issuer: company.issuer, claim: 'groups' }, roles);
  await detour();
  await setUpWith(admin, dashboard, first, roles);
  await isOut();
  await detour();
  // Entra ID goes by another ID
  await setUpWith(admin, dashboard, { ...first, kind: 'entra' }, roles);
  await isOut();
  fake.claims = { ...fake.claims, sub: 'person-2', oid: 'object-2', preferred_username: 'lena', name: 'Lena Novak' };
  await expect(accountMenu(await signInAgain())).toBeVisible();

  // Without a detour, everybody would get another ID at once
  const { page } = admin;
  await page.goto('/settings/login/company');
  await page.getByRole('button', { name: 'Connection' }).click();
  await fillConnectionAs(page, 'Okta', fake.issuer);
  await pressTest(page);
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('This address belongs to another kind of provider.');
  await expect(page.getByRole('button', { name: 'Next: roles' })).toBeDisabled();

  // Google has a domain on top
  await detour();
  await setUpWith(admin, dashboard, { kind: 'google', issuer: fake.issuer, domain: 'acme.example' }, []);
  fake.claims = { sub: 'person-3', hd: 'acme.example', name: 'Ben Ode', email: 'ben@acme.example' };
  await expect((await signInAgain()).getByRole('alert')).toContainText('An admin has to choose a role');
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${await idOf(admin, dashboard, 'sso:ben@acme.example')}`, {})).status).toBe(200);
  const asKeycloak = () => setUpWith(admin, dashboard, { kind: 'keycloak', issuer: fake.issuer, claim: 'hd' }, [{ group: 'acme.example', role: 'reviewer' }]);
  await asKeycloak();
  await isOut();

  // Somebody who is there twice, once as each kind, loses the tokens of both
  await setUpWith(admin, dashboard, { kind: 'google', issuer: fake.issuer, domain: 'acme.example' }, []);
  fake.claims = { sub: 'person-4', hd: 'acme.example', name: 'Ida Holm', email: 'ida@acme.example' };
  await signInAgain();
  await expect.poll(async () => (await people(admin, dashboard)).some(({ name }) => name === 'Ida Holm')).toBe(true);
  inDatabase(dashboard, (db) => db.exec("INSERT INTO token (id, hash, hint, userId, name, createdAt) SELECT 'ida', 'ida', 'abcd', id, 'agent', '2027-01-01' FROM user WHERE name = 'Ida Holm'"));
  await asKeycloak();
  await expect(accountMenu(await signInAgain())).toBeVisible();
  const both = (await people(admin, dashboard)).filter(({ name }) => name === 'Ida Holm');
  const [ida, before] = [both.find(({ isOld }) => !isOld)!, both.find(({ isOld }) => isOld)!];
  // What the old entry may do does not count, and an admin is not removed through it without a confirmation
  const roleOf = (id: string, role: string) => inDatabase(dashboard, (db) => db.prepare('UPDATE user SET role = ? WHERE id = ?').run(role, id));
  roleOf(ida.id, 'admin');
  roleOf(before.id, 'none');
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${before.id}`, {})).status).toBe(423);
  roleOf(ida.id, 'reviewer');
  roleOf(before.id, 'admin');
  expect((await as(admin, dashboard, 'DELETE', `/api/auth/people/${ida.id}`, {})).status).toBe(200);
  expect(inDatabase(dashboard, (db) => db.prepare("SELECT id FROM token WHERE id = 'ida'").all())).toEqual([]);
});

test.describe('the mode of the login', () => {
  test('never loses the people of a company without somebody saying so', async ({ dashboard, browser, net, company }) => {
    test.setTimeout(180_000);
    const admin = await openAdmin(browser, dashboard, net);
    await setUp(admin, company);
    const nora = await enter(browser, dashboard, net, 'nora');
    await expect(accountMenu(nora.page)).toBeVisible();
    const count = () => inDatabase(dashboard, (db) => [db.prepare('SELECT COUNT(*) AS n FROM user').get()!.n, db.prepare('SELECT COUNT(*) AS n FROM sign_in_method WHERE isOn = 1').get()!.n]);
    const { port } = new URL(dashboard.url);

    // The command makes no link for somebody whose password is elsewhere
    const noLink = dashboard.run(['--auth-link', 'sso:nora']);
    expect(noLink).toMatchObject({ code: 1, text: expect.stringContaining('The usernames are: priya') });
    await dashboard.stop();
    for (const left of ['password', 'external', 'off']) {
      const { code, text } = dashboard.run(['--dashboard', '--no-open', '--port', port], { SPEC_WORKFLOW_AUTH: left, ...(left !== 'password' && { SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0' }) });
      expect({ code, text }).toMatchObject({ code: REFUSED });
      expect(count()).toEqual([2, 1]);
    }
    // Off and on again: signed out, and everybody can come back
    const { SPEC_WORKFLOW_ALLOWED_HOSTS: names } = dashboard.env;
    delete dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS;
    await dashboard.start(['--auth', 'off']);
    await dashboard.stop();
    // Without the public name, the start says why nobody from the company gets in
    await dashboard.start(['--auth', 'accounts']);
    expect(dashboard.log).toContain(`Nobody can sign in with the company login, because ${NAME} is not in SPEC_WORKFLOW_ALLOWED_HOSTS`);
    await dashboard.stop();
    dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS = names!;
    await dashboard.start();
    expect(dashboard.log).not.toContain('Nobody can sign in');
    expect(await sessionOf(nora, dashboard)).toBe(401);
    await nora.page.goto('/');
    await nora.page.getByRole('link', { name: 'Continue with Acme login' }).click();
    await expect(accountMenu(nora.page)).toBeVisible();

    // One password: the local admin stays, although the one from the company is older
    inDatabase(dashboard, (db) => db.exec("UPDATE user SET createdAt = '2020-01-01T00:00:00.000Z' WHERE method = 'sso'"));
    await dashboard.stop();
    await dashboard.start(['--auth', 'password']);
    expect(dashboard.log).toContain('the one of Priya Shah. 1 other people were removed');
    expect(count()).toEqual([1, 0]);
    expect((await signIn(dashboard, PASSWORD)).status).toBe(200);
    expect((await call(dashboard.url, 'GET', '/api/auth/sso', { host: NAME })).status).toBe(409);
  });
});

test.describe('without a fixed address', () => {
  test.use({ env: async ({ net }, use) => use({ ...net.env, SPEC_WORKFLOW_ALLOWED_HOSTS: '.example.com' }) });

  test('the page says what is missing, and a database from before gets the new tables', async ({ dashboard, browser }, testInfo) => {
    const admin = await createFirstAdmin(browser, dashboard);
    await dashboard.addProject('shop', await admin.headers());
    await dashboard.stop();
    makeOlder(dashboard, 2);
    await dashboard.start();
    await admin.page.goto('/settings/login/company');
    await expect(admin.page.getByText('This needs a fixed address with https://')).toBeVisible();
    await expect(admin.page.getByLabel('Client ID')).toHaveCount(0);
    await admin.page.screenshot({ path: testInfo.outputPath('no-address.png') });
    const refused = await call(dashboard.url, 'POST', '/api/auth/sso/settings/test', await admin.headers(), { kind: 'okta', issuer: 'https://acme.okta.com', clientId: 'x', name: 'x', secret: 'x', claim: 'groups' });
    expect([refused.status, refused.body]).toEqual([409, expect.stringContaining('needs a fixed address with https://')]);
  });
});

test.describe('one password', () => {
  test.use({ args: ['--auth', 'password'] });
  test('has no company login', async ({ dashboard }) => {
    const headers = { origin: dashboard.url, cookie: await setPassword(dashboard) };
    for (const path of ['', '/settings', '/test', '/confirm']) expect((await call(dashboard.url, 'GET', `/api/auth/sso${path}`, headers)).status).toBe(409);
  });
});
