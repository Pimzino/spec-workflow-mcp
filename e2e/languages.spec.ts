import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Dashboard } from './helpers/dashboard';
import { inDatabase } from './helpers/login';
import { expect, test } from './helpers/test';

const languages = readdirSync(join(import.meta.dirname, '../src/dashboard_frontend/src/locales')).map((file) => file.replace('.json', ''));
const pages = ['/', '/reviews', '/specs', '/specs/checkout-redesign/tasks', '/tasks', '/logs', '/activity', '/steering', '/automation', '/connect', '/connect/claude-desktop', '/settings/login', '/settings/about', '/projects'];

async function checkPage(page: Page, name: string, width: number, language: string) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  // Late text and fonts change the widths
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
  const state = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const tables = [...document.querySelectorAll('table')].filter((table) => table.offsetWidth > table.parentElement!.clientWidth + 1).length;
    return { sideways: Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth), tables, text: document.body.innerText };
  });
  expect.soft(state.sideways, `${name} at ${width}px scrolls sideways`).toBeLessThanOrEqual(0);
  expect.soft(state.tables, `${name} at ${width}px cuts a table`).toBe(0);
  // A missing text shows its key, such as `nav.reviews`
  expect.soft(state.text, `${name} shows a text key`).not.toMatch(/\b(?:nav|connect|ui|status|phase|overview|reviews?|specs?|tasks|logs|table|automation|prefs|about|steering|projects|activity|editor|version|login|loginSettings|tokens|people|groups|company|directory)\.[a-z][A-Za-z.]+\b(?<!\.md)(?<!\.ts)/);
}

for (const language of languages) {
  test(`every page fits and is translated: ${language}`, async ({ page }) => {
    test.slow();
    await page.addInitScript((code) => localStorage.setItem('preferred-language', code), language);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of pages) {
        await page.goto(path);
        await checkPage(page, path, width, language);
      }
    }
  });
}

/** Every language, on a desktop and a phone. */
async function checkEverywhere(page: Page, name: string, path: string, outputPath: (file: string) => string) {
  for (const language of languages) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/favicon.svg');
      await page.evaluate((chosen) => localStorage.setItem('preferred-language', chosen), language);
      await page.goto(path);
      await checkPage(page, name, width, language);
      await page.screenshot({ path: outputPath(`${name}-${language}-${width}.png`) });
    }
  }
}

test.describe('after an update', () => {
  test.use({ allowErrors: [/404|502|ERR_FAILED/] });
  test('the page of a new version says that the old one still runs, in every language', async ({ page, dashboard }, testInfo) => {
    test.slow();
    const title = page.getByRole('alert').getByRole('heading');
    // 3.3.0 has no such address. This is what a server says about one that it does not have
    await page.route('**/api/auth/session', (route) => route.continue({ url: `${dashboard.url}/api/auth/none` }));
    await checkEverywhere(page, 'updated', '/', (file) => testInfo.outputPath(file));
    await page.evaluate(() => localStorage.setItem('preferred-language', 'en'));
    await page.goto('/');
    await expect(title).toHaveText('The dashboard was updated');
    // Other answers, such as those of a proxy, and none at all keep their own message
    for (const answer of [{ status: 404, body: '<h1>Not Found</h1>' }, { status: 404, json: { error: 'No such tunnel' } }, { status: 502, json: { error: 'Not found' } }, undefined]) {
      await page.unroute('**/api/auth/session');
      await page.route('**/api/auth/session', (route) => (answer ? route.fulfill(answer) : route.abort()));
      await page.goto('/');
      await expect(title).toHaveText('This page could not load');
    }
    // Once it has been started again, the page goes on
    await page.unroute('**/api/auth/session');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  });
});

/** Without a type, because there is no content. */
async function signOut(page: Page, dashboard: Dashboard) {
  expect((await page.request.post('/api/auth/sign-out', { headers: { origin: dashboard.url } })).status()).toBe(200);
  await page.goto('/');
  await expect(page.locator('input[type=password]')).toBeVisible();
}

test.describe('the login', () => {
  test.use({ allowErrors: [/401|410/] });
  test('its pages fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    test.setTimeout(240_000);
    await dashboard.stop();
    await dashboard.start(['--auth', 'password']);
    const code = /\/setup#(\S+)/.exec(dashboard.log)![1]!;
    const each = (name: string, path: string) => checkEverywhere(page, name, path, (file) => testInfo.outputPath(file));
    await each('get-the-link', '/');
    await each('set-password', `/setup#${code}`);
    const origin = { origin: dashboard.url, 'content-type': 'application/json' };
    const reply = await page.request.post('/api/auth/link', { headers: origin, data: { code, password: 'correct horse battery' } });
    expect(reply.status()).toBe(200);
    await page.request.post('/api/auth/tokens', { headers: origin, data: { name: 'Claude Code on a laptop with a very long name', password: 'correct horse battery' } });
    await each('tokens', '/settings/tokens');
    await each('login-on', '/settings/login');
    await each('connect', '/connect/cursor');
    await signOut(page, dashboard);
    await each('sign-in', '/');
  });

  /** A dashboard with accounts. `each` opens a page in every language. */
  const openTeam = async (page: Page, dashboard: Dashboard, outputPath: (file: string) => string) => {
    test.setTimeout(240_000);
    await dashboard.stop();
    await dashboard.start(['--auth', 'accounts']);
    const headers = { origin: dashboard.url, 'content-type': 'application/json' };
    const password = 'correct horse battery';
    const post = async (path: string, data: object) => {
      const reply = await page.request.post(`/api/${path}`, { headers, data });
      expect(reply.status(), await reply.text()).toBe(200);
      return (await reply.json()) as { url: string };
    };
    return {
      each: (name: string, path: string) => checkEverywhere(page, name, path, outputPath),
      post,
      password,
      link: `/setup#${/\/setup#(\S+)/.exec(dashboard.log)![1]!}`,
      createAdmin: () => post('auth/link', { code: /\/setup#(\S+)/.exec(dashboard.log)![1]!, name: 'Maximiliane von Hohenfels-Oberndorf', username: 'maximiliane.hohenfels', password }),
      invite: async (name: string, username: string, role: string) => new URL((await post('auth/people', { name, username, role, password })).url),
    };
  };

  test('the pages in front of accounts fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    const { each, post, password, link, createAdmin, invite } = await openTeam(page, dashboard, (file) => testInfo.outputPath(file));
    await each('team-get-the-link', '/');
    await each('team-first-account', link);
    await createAdmin();
    const invitation = await invite('Lena Novak', 'lena', 'viewer');
    await signOut(page, dashboard);
    await each('team-sign-in', '/');
    await each('team-invitation', invitation.pathname + invitation.hash);
    await each('team-link-gone', '/setup#none');
    await post('auth/link', { code: invitation.hash.slice(1), password });
    await each('team-viewer-connect', '/connect/cursor');
  });

  test('the pages of a team fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    const { each, post, password, createAdmin, invite } = await openTeam(page, dashboard, (file) => testInfo.outputPath(file));
    await createAdmin();
    await invite('Tom Berg', 'tom', 'reviewer');
    await post('auth/tokens', { name: 'Claude Code on a laptop with a very long name', password });
    const [project] = (await (await page.request.get('/api/projects/list')).json()) as { projectId: string }[];
    const review = await dashboard.approval('shop', 'order-tracking');
    await post(`projects/${project!.projectId}/approvals/${review.id}/approve`, {});
    await dashboard.write('shop', 'approvals/order-tracking/by_hand.json', JSON.stringify({ ...review, id: 'by_hand', status: 'approved', respondedAt: new Date().toISOString() }));
    await each('team-people', '/settings/people');
    await each('team-login-on', '/settings/login');
    await each('team-tokens', '/settings/tokens');
    await each('team-history', '/specs/order-tracking/history');
  });

  test('the pages of the company login fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    dashboard.env.SPEC_WORKFLOW_ALLOWED_HOSTS = 'dashboard.example.com';
    const { each, createAdmin } = await openTeam(page, dashboard, (file) => testInfo.outputPath(file));
    test.setTimeout(480_000);
    await each('company-closed-window', '/signed-in#problem=not-fresh');
    await createAdmin();
    const roles = [{ group: 'Spec Admins', role: 'admin' }, { group: '0bbe91cc-b69e-414d-85a6-a043d6752215', role: 'reviewer' }];
    const turn = (isOn: number, settings: object) => inDatabase(dashboard, (db) => db.prepare("INSERT OR REPLACE INTO sign_in_method (method, isOn, settings, secret) VALUES ('sso', ?, ?, 'x')").run(isOn, JSON.stringify({ clientId: 'spec-workflow', name: 'Acme Holding International login', address: 'https://dashboard.example.com', roles, ...settings })));
    await each('company-elsewhere', '/settings/login/company');
    // It answers only on its public address, which does not exist here
    await page.route('**/api/auth/sso/settings?*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), redirectUri: `${dashboard.url}/api/auth/callback/sso` } });
    });
    const okta = { kind: 'okta', issuer: 'https://acme.okta.com', claim: 'groups' };
    turn(0, okta);
    await each('company-connection', '/settings/login/company');
    turn(0, { kind: 'google', issuer: 'https://accounts.google.com', domain: 'example.com', roles: [] });
    await each('company-google', '/settings/login/company');
    turn(1, okta);
    await each('company-roles', '/settings/login/company');
    await each('company-methods', '/settings/login');
    turn(1, { ...okta, address: 'https://before.example.com' });
    await each('company-moved', '/settings/login/company');
    turn(1, okta);
    // One in each state
    inDatabase(dashboard, (db) => {
      for (const [id, role, provider] of [['a', 'reviewer', 'acme.okta.com'], ['b', 'none', 'acme.okta.com'], ['c', 'blocked', 'acme.okta.com'], ['d', 'viewer', 'login.before.example']]) {
        db.exec(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, username, displayUsername, role, method, lastSignInAt) VALUES ('${id}', 'Tom Berg', '${id}@sso.invalid', 0, '2027-01-01', '2027-01-01', 'sso:${id}', 'sso:${id}', '${role}', 'sso', '2026-01-01T00:00:00.000Z');
          INSERT INTO account (id, providerId, accountId, userId, createdAt, updatedAt) VALUES ('${id}', 'sso https://${provider}', '${id}', '${id}', '2027-01-01', '2027-01-01');
          INSERT INTO token (id, hash, hint, userId, name, createdAt) VALUES ('${id}', '${id}', 'abcd', '${id}', 'Claude Code on a laptop', '2027-01-01T00:00:00.000Z')`);
      }
    });
    await each('company-people', '/settings/people');
    await each('company-tokens', '/settings/tokens');
    await signOut(page, dashboard);
    await each('company-sign-in', '/sign-in#too-many-groups');
    turn(1, { ...okta, address: 'https://before.example.com' });
    await each('company-moved-sign-in', '/');
  });

  test('the pages of Active Directory fit and are translated in every language', async ({ page, dashboard }, testInfo) => {
    const { each, createAdmin } = await openTeam(page, dashboard, (file) => testInfo.outputPath(file));
    test.setTimeout(480_000);
    await createAdmin();
    const group = (name: string, role: string, i: number) => ({ group: `S-1-5-21-1-2-3-${i}`, name, path: 'corp.example / Groups / Engineering and Infrastructure', role });
    const settings = { servers: ['dc1.corp.invalid', 'dc2.corp.invalid'], account: 'svc-specs@corp.invalid', domain: { id: 'a'.repeat(32), name: 'corp.invalid' }, maxTries: 4, roles: [group('Spec Workflow Administrators', 'admin', 1), group('Product Team', 'reviewer', 2)] };
    const turn = (isOn: number) => inDatabase(dashboard, (db) => db.prepare("INSERT OR REPLACE INTO sign_in_method (method, isOn, settings, secret) VALUES ('ad', ?, ?, 'x')").run(isOn, JSON.stringify(settings)));
    turn(0);
    await each('directory-connection', '/settings/login/directory');
    // What the test can say, without a domain
    const lock = { threshold: 10, tries: 4, quietSeconds: 1860 };
    const answers = { ok: { tested: 'x', domain: 'corp.invalid', lock }, ...Object.fromEntries(['down', 'no-certificate', 'untrusted', 'expired', 'wrong-name', 'not-ad', 'account', 'unreadable', 'other-domain', 'locks-at-once'].map((problem) => [problem, { problem, server: 'dc1.corp.invalid', issuer: 'Corp Root CA' }])) };
    let answer: object = {};
    await page.route('**/api/auth/ad/settings/test', (route) => route.fulfill({ json: answer }));
    for (const language of languages) {
      await page.setViewportSize({ width: 390, height: 800 });
      await page.evaluate((chosen) => localStorage.setItem('preferred-language', chosen), language);
      await page.goto('/settings/login/directory');
      for (const [name, next] of Object.entries(answers)) {
        answer = next;
        // Takes the last result away, so that nothing below is about that one
        await page.locator('textarea').press('Enter');
        await expect(page.locator('li .text-ok, li .text-bad')).toHaveCount(0);
        await page.locator('input[name=password]').fill('x');
        await page.locator('button[type=submit]').click();
        await expect(page.locator('li', { has: page.locator(`.${name === 'ok' ? 'text-ok' : 'text-bad'}`) }).first()).toBeVisible();
        await checkPage(page, `directory-test-${name}-${language}`, 390, language);
      }
      await page.screenshot({ path: testInfo.outputPath(`directory-test-${language}.png`), fullPage: true });
    }
    turn(1);
    await each('directory-roles', '/settings/login/directory');
    await each('directory-methods', '/settings/login');
    inDatabase(dashboard, (db) => {
      for (const [id, role, domain] of [['a', 'reviewer', 'a'], ['b', 'none', 'a'], ['c', 'blocked', 'a'], ['d', 'viewer', 'b']]) {
        db.exec(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, username, displayUsername, role, method, lastSignInAt) VALUES ('${id}', 'Tom Berg', '${id}@ad.invalid', 0, '2027-01-01', '2027-01-01', 'ad:${id}', 'ad:${id}', '${role}', 'ad', '2026-01-01T00:00:00.000Z');
          INSERT INTO account (id, providerId, accountId, userId, createdAt, updatedAt) VALUES ('${id}', 'ad ${domain!.repeat(32)}', '${id.repeat(32)}', '${id}', '2027-01-01', '2027-01-01');
          INSERT INTO directory_person (userId, passwordSetAt, checkedAt) VALUES ('${id}', '1', 0);
          INSERT INTO token (id, hash, hint, userId, name, createdAt) VALUES ('${id}', '${id}', 'abcd', '${id}', 'Claude Code on a laptop', '2027-01-01T00:00:00.000Z')`);
      }
    });
    await each('directory-people', '/settings/people');
    await each('directory-tokens', '/settings/tokens');
    await signOut(page, dashboard);
    await each('directory-sign-in', '/');
  });
});
