import { request as httpRequest } from 'node:http';
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { BrowserContext, Page } from '@playwright/test';
import { Dashboard, freePort } from './helpers/dashboard';
import { RECORDED, TUNNEL_NAME } from './helpers/recorded-headers';
import { seedShop } from './helpers/seed';
import { expect, test as base } from './helpers/test';

const PASSWORD = 'correct horse battery staple';
const REFUSED = 78;

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Sends exactly these headers. fetch would replace some, such as Host. */
function call(url: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> {
  const { port } = new URL(url);
  return new Promise((resolve, reject) => {
    const sent = httpRequest({ agent: false, host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, ...(body !== undefined && { 'content-type': 'application/json' }), ...headers } }, (reply) => {
      let text = '';
      reply.setEncoding('utf8').on('data', (chunk) => (text += chunk)).on('end', () => resolve({ status: reply.statusCode!, headers: reply.headers, body: text }));
    });
    sent.on('upgrade', (reply, socket) => {
      socket.destroy();
      resolve({ status: reply.statusCode!, headers: reply.headers, body: '' });
    });
    sent.on('error', reject).end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const codeIn = (text: string) => {
  const code = /\/setup#([\w-]{43})$/m.exec(text)?.[1];
  if (!code) throw new Error(`No link in:\n${text}`);
  return code;
};
const cookieOf = ({ headers }: Reply) => (headers['set-cookie'] as string[]).filter((cookie) => !/Max-Age=0/.test(cookie)).map((cookie) => cookie.split(';')[0]).join('; ');

/** Uses the link that the start printed. */
async function setPassword(dashboard: Dashboard, text = dashboard.log, password = PASSWORD): Promise<string> {
  const reply = await call(dashboard.url, 'POST', '/api/auth/link', { origin: dashboard.url }, { code: codeIn(text), password });
  expect(reply.status, reply.body).toBe(200);
  return cookieOf(reply);
}

const signIn = (dashboard: Dashboard, password: string, headers: Record<string, string> = {}) =>
  call(dashboard.url, 'POST', '/api/auth/sign-in', { origin: dashboard.url, ...headers }, { method: 'local', password });

const connect = async (url: string, token?: string) => {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} } }));
  return client;
};

const test = base.extend<{ args: string[]; env: Record<string, string>; seed: boolean }>({
  args: [['--auth', 'password'], { option: true }],
  env: [{}, { option: true }],
  seed: [true, { option: true }],
  dashboard: async ({ args, env, seed }, use, testInfo) => {
    const dashboard = await Dashboard.create(env, args);
    if (seed) await seedShop(dashboard);
    await dashboard.start();
    await use(dashboard);
    await dashboard.stop();
    await mkdir(testInfo.outputDir, { recursive: true });
    await writeFile(testInfo.outputPath('audit.log'), await readFile(join(dashboard.home, 'audit.log'), 'utf8').catch(() => ''));
    await dashboard.dispose();
  },
  // The browser reports every refused request
  allowErrors: [/401|409|410|429|no valid credentials available/],
});

/** From the approved design. A route that is not here, or that the program knows and this list does not, fails the test. */
const WHO: Record<string, 'public' | 'token' | 'viewer' | 'reviewer' | 'admin'> = {
  'POST /register': 'public',
  'GET /*': 'public', 'GET /favicon.ico': 'public', 'OPTIONS *': 'public', 'GET /api/test': 'public', 'POST /api/auth/sign-in': 'public', 'POST /api/auth/link': 'public',
  'GET /mcp': 'token', 'POST /mcp': 'token', 'DELETE /mcp': 'token',
  'GET /ws': 'viewer', 'GET /api/auth/session': 'viewer', 'POST /api/auth/sign-out': 'viewer', 'GET /api/start-at-login': 'viewer', 'GET /api/changelog/:version': 'viewer',
  'GET /api/jobs': 'viewer', 'GET /api/jobs/:jobId': 'viewer', 'GET /api/jobs/:jobId/history': 'viewer', 'GET /api/jobs/:jobId/stats': 'viewer',
  'GET /api/projects/list': 'viewer', 'GET /api/projects/summary': 'viewer',
  'GET /api/projects/:projectId/activity': 'viewer', 'GET /api/projects/:projectId/approvals': 'viewer', 'GET /api/projects/:projectId/approvals/:id/content': 'viewer',
  'GET /api/projects/:projectId/approvals/:id/diff': 'viewer', 'GET /api/projects/:projectId/approvals/:id/snapshots': 'viewer', 'GET /api/projects/:projectId/approvals/:id/snapshots/:version': 'viewer',
  'GET /api/projects/:projectId/changelog/:version': 'viewer', 'GET /api/projects/:projectId/info': 'viewer', 'GET /api/projects/:projectId/specs': 'viewer', 'GET /api/projects/:projectId/specs/:name': 'viewer',
  'GET /api/projects/:projectId/specs/:name/all': 'viewer', 'GET /api/projects/:projectId/specs/:name/all/archived': 'viewer', 'GET /api/projects/:projectId/specs/:name/assets/*': 'viewer',
  'GET /api/projects/:projectId/specs/:name/implementation-log': 'viewer', 'GET /api/projects/:projectId/specs/:name/implementation-log/task/:taskId/stats': 'viewer',
  'GET /api/projects/:projectId/specs/:name/tasks/progress': 'viewer', 'GET /api/projects/:projectId/specs/archived': 'viewer', 'GET /api/projects/:projectId/steering/:name': 'viewer', 'GET /api/projects/:projectId/tasks': 'viewer',
  'GET /api/auth/tokens': 'reviewer', 'POST /api/auth/tokens': 'reviewer', 'DELETE /api/auth/tokens/:id': 'reviewer',
  'POST /api/projects/:projectId/approvals/:id/:action': 'reviewer', 'POST /api/projects/:projectId/approvals/:id/snapshot': 'reviewer', 'POST /api/projects/:projectId/approvals/batch/:action': 'reviewer', 'POST /api/projects/:projectId/approvals/batch/undo': 'reviewer',
  'POST /api/projects/:projectId/specs/:name/archive': 'reviewer', 'POST /api/projects/:projectId/specs/:name/unarchive': 'reviewer', 'POST /api/projects/:projectId/specs/:name/implementation-log': 'reviewer',
  'PUT /api/projects/:projectId/specs/:name/:document': 'reviewer', 'PUT /api/projects/:projectId/specs/:name/implementation-log/:logId/discoveries/:id': 'reviewer', 'PUT /api/projects/:projectId/specs/:name/tasks/:taskId/status': 'reviewer', 'PUT /api/projects/:projectId/steering/:name': 'reviewer',
  'POST /api/auth/mode': 'admin', 'POST /api/jobs': 'admin', 'PUT /api/jobs/:jobId': 'admin', 'DELETE /api/jobs/:jobId': 'admin', 'POST /api/jobs/:jobId/run': 'admin', 'POST /api/projects/add': 'admin', 'DELETE /api/projects/:projectId': 'admin',
};
/** Signing out would end the session that the next requests need. Another test covers it. */
const SKIPPED = ['POST /api/auth/sign-out'];

/** Real requests, but about things that do not exist, so they change nothing. */
function toPath(route: string, projectId: string): string {
  return route.replace(/^\S+ /, '').replace(':projectId', route.startsWith('DELETE') ? 'none' : projectId).replace(':version', '1').replace(/:document|:name/g, 'product').replace(':action', 'approve').replace(/:\w+/g, 'none').replace('/*', '/none.png');
}

test.describe('every route, by role', () => {
  for (const [name, options] of Object.entries({
    off: { args: [], env: {} },
    external: { args: ['--auth', 'external'], env: { SPEC_WORKFLOW_ALLOWED_HOSTS: 'specs.example.com' } },
    password: { args: ['--auth', 'password'], env: {} },
  })) {
    test.describe(name, () => {
      test.use(options as { args: string[]; env: Record<string, string> });
      test(`${name}`, async ({ dashboard }, testInfo) => {
        test.slow();
        const { ROUTES } = (await import(pathToFileURL(join(import.meta.dirname, '..', 'dist', 'dashboard', 'access.js')).href)) as { ROUTES: Record<string, string[]> };
        expect(Object.keys(WHO).sort()).toEqual(Object.values(ROUTES).flat().sort());
        expect(WHO).toEqual(Object.fromEntries(Object.entries(ROUTES).flatMap(([who, routes]) => routes.map((route) => [route, who]))));

        const { url } = dashboard;
        const origin = { origin: url };
        const visitors: Record<string, { role?: string; headers: Record<string, string> }> = { nobody: { headers: origin } };
        if (name === 'password') {
          const cookie = await setPassword(dashboard);
          const { token } = JSON.parse((await call(url, 'POST', '/api/auth/tokens', { ...origin, cookie }, { name: 'agent' })).body) as { token: string };
          const bearer = { ...origin, authorization: `Bearer ${token}` };
          for (const role of ['viewer', 'reviewer', 'admin']) {
            visitors[role] = { role, headers: { ...origin, cookie } };
            visitors[`token of ${role}`] = { role, headers: bearer };
          }
        }
        const projectId = await dashboard.addProject('shop', visitors.admin?.headers);
        const allowed = (who: string, visitor: string, role?: string) => {
          if (name !== 'password' || who === 'public') return true;
          const rank = ['viewer', 'reviewer', 'admin'].indexOf(role ?? '');
          if (visitor.startsWith('token')) return who === 'token' && rank >= 1;
          return who !== 'token' && rank >= ['viewer', 'reviewer', 'admin'].indexOf(who);
        };

        const matrix: Record<string, Record<string, number>> = {};
        const wrong: string[] = [];
        for (const [visitor, { role, headers }] of Object.entries(visitors)) {
          if (role) {
            // People with other roles come with the accounts. The roles themselves count already.
            const db = new DatabaseSync(join(dashboard.home, 'auth.db'), { timeout: 5000 });
            db.prepare('UPDATE user SET role = ?').run(role);
            db.close();
          }
          for (const [route, who] of Object.entries(WHO)) {
            if (SKIPPED.includes(route)) continue;
            const method = route.split(' ')[0]!;
            const extra: Record<string, string> = route === 'GET /ws' ? { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' } : {};
            const path = route === 'OPTIONS *' ? '/api/test' : toPath(route, projectId);
            const reply = await call(url, method, path, { ...headers, ...extra }, ['POST', 'PUT'].includes(method) ? {} : undefined);
            (matrix[route] ??= { })[visitor] = reply.status;
            // 401 to a wrong password is not about the route
            const refused = [401, 403].includes(reply.status) && !/^{"error":"Wrong password/.test(reply.body);
            if (refused === allowed(who, visitor, role)) wrong.push(`${visitor}: ${route} gave ${reply.status}`);
            if (reply.body === '{"error":"Not found"}' && path !== '/none.png') wrong.push(`${route} is not a route`);
          }
        }
        await testInfo.attach('matrix.json', { body: JSON.stringify(matrix, null, 1), contentType: 'application/json' });
        await writeFile(testInfo.outputPath('matrix.json'), JSON.stringify(matrix, null, 1));
        expect(wrong).toEqual([]);
      });
    });
  }
});

test.describe('without a login', () => {
  test.use({ args: [], allowErrors: [/specs\.example\.com/] });

  test('requests that came through a tunnel or a proxy are refused', async ({ dashboard, page }, testInfo) => {
    const answers: Record<string, number> = {};
    for (const path of ['/', '/api/projects/list', '/mcp', '/api/test']) {
      for (const [name, headers] of Object.entries(RECORDED)) answers[`${name}: ${path}`] = (await call(dashboard.url, 'GET', path, headers)).status;
    }
    expect(Object.values(answers).filter((status) => status !== 403)).toEqual([]);
    expect((await call(dashboard.url, 'GET', '/api/projects/list', { host: '192.168.1.20:5000' })).status).toBe(403);
    expect((await call(dashboard.url, 'GET', '/', RECORDED['cloudflared, default'])).body).toContain('start it with --auth password');
    expect((await call(dashboard.url, 'GET', '/api/projects/list')).status).toBe(200);
    await testInfo.attach('answers.json', { body: JSON.stringify(answers, null, 1), contentType: 'application/json' });
    await page.goto('/');
    await expect(page.getByText('This dashboard is open to others.')).toHaveCount(0);
  });

  test('the page warns when the address is public and the server could not know', async ({ dashboard, page }) => {
    await dashboard.addProject('shop');
    // Like a forwarder that leaves no trace: the browser sees another name than the server
    const { port } = new URL(dashboard.url);
    await page.route('http://specs.example.com/**', async (route) => {
      const { pathname, search } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: `http://localhost:${port}${pathname}${search}`, headers: { accept: route.request().headers().accept ?? '*/*' } }) });
    });
    await page.goto('http://specs.example.com/');
    await expect(page.getByRole('alert')).toContainText('This dashboard is open to others.');
    // Nothing answers to this name without the route, so the page leaves first
    await page.goto('about:blank');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});

test.describe('the start', () => {
  test.use({ args: [], seed: false });

  test('refuses what is public without a login, and remembers the choice', async ({ dashboard }, testInfo) => {
    await dashboard.stop();
    const port = String(await freePort());
    const transcript: string[] = [];
    const start = (args: string[], env: Record<string, string> = {}) => {
      const all = ['--dashboard', '--no-open', '--port', port, ...args];
      const { code, text } = dashboard.run(all, env);
      transcript.push(`${Object.entries(env).map((pair) => `${pair.join('=')} `).join('')}spec-workflow-mcp ${all.join(' ')}\n${text}exit code ${code}\n`);
      return { code, text };
    };
    const refused = (reason: string, args: string[], env?: Record<string, string>) => {
      const { code, text } = start(args, env);
      expect(text).toContain(reason);
      expect(code).toBe(REFUSED);
    };
    const names = { SPEC_WORKFLOW_ALLOWED_HOSTS: 'specs.example.com' };
    refused('Reason: SPEC_WORKFLOW_ALLOWED_HOSTS contains specs.example.com', [], names);
    refused('Reason: It listens on 0.0.0.0', [], { SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0' });
    refused('Reason: It listens on 192.168.1.5', [], { SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0', SPEC_WORKFLOW_PUBLISHED_ADDRESS: '192.168.1.5' });
    refused('SPEC_WORKFLOW_ALLOWED_HOSTS is empty', ['--auth', 'external']);
    refused('must have full names', ['--auth', 'external'], { SPEC_WORKFLOW_ALLOWED_HOSTS: '.trycloudflare.com' });
    refused('so people could go around that login', ['--auth', 'external'], { ...names, SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0' });
    expect(start(['--auth', 'accounts'])).toMatchObject({ code: 1, text: expect.stringContaining('must be off, password, external') });
    expect(dashboard.run(['--auth', 'password'])).toMatchObject({ code: 1, text: expect.stringContaining('--auth belongs to the dashboard') });
    expect(dashboard.run(['--auth-link'])).toMatchObject({ code: 1, text: expect.stringContaining('The dashboard has no login') });
    // A refusal saves nothing
    expect(await readdir(dashboard.home)).not.toContain('auth.db');

    // The address inside a container does not count when Docker publishes the port only on this computer
    Object.assign(dashboard.env, { SPEC_WORKFLOW_BIND_ADDRESS: '0.0.0.0', SPEC_WORKFLOW_PUBLISHED_ADDRESS: '127.0.0.1' });
    await dashboard.start();
    await dashboard.stop();
    for (const name of ['SPEC_WORKFLOW_BIND_ADDRESS', 'SPEC_WORKFLOW_PUBLISHED_ADDRESS']) delete dashboard.env[name];

    await dashboard.start(['--auth', 'password']);
    const cookie = await setPassword(dashboard);
    const isSignedIn = async () => (await call(dashboard.url, 'GET', '/api/auth/session', { cookie })).status;
    expect(await isSignedIn()).toBe(200);
    await dashboard.stop();

    // Remembered, also with a public name. The session survives a restart.
    Object.assign(dashboard.env, names);
    await dashboard.start([]);
    expect(dashboard.log).not.toContain('/setup#');
    expect(await isSignedIn()).toBe(200);
    await dashboard.stop();

    if (process.platform !== 'win32') expect((await stat(join(dashboard.home, 'auth.db'))).mode & 0o777).toBe(0o600);

    // Losing one of the two files never turns the login off
    const settings = join(dashboard.home, 'settings.json');
    const database = join(dashboard.home, 'auth.db');
    const [before, beforeDatabase] = [await readFile(settings), await readFile(database)];
    await rm(settings);
    refused('settings.json does not know about the login', []);
    await writeFile(settings, '{"auth": "pass');
    refused('settings.json cannot be read', []);
    refused('settings.json cannot be read', ['--auth', 'off']);
    await rm(database);
    refused('If you never had a login, delete settings.json', []);
    await writeFile(settings, before);
    refused('auth.db does not know about the login', []);
    await writeFile(database, 'this is not a database, but it is longer than a header would be. '.repeat(20));
    refused('auth.db cannot be read', []);

    // Setting it up again is the way on. It gives out no data, and keeps the damaged file.
    await dashboard.start(['--auth', 'password']);
    expect(await isSignedIn()).toBe(401);
    codeIn(dashboard.log);
    expect((await readdir(dashboard.home)).filter((name) => name.startsWith('auth.db.damaged-'))).toHaveLength(1);
    await dashboard.stop();
    await writeFile(database, beforeDatabase);

    // Off and on again ends the sessions, and keeps the password
    for (const name of Object.keys(names)) delete dashboard.env[name];
    await dashboard.start(['--auth', 'off']);
    expect(await isSignedIn()).toBe(200);
    expect(await (await fetch(`${dashboard.url}/api/auth/session`)).json()).toMatchObject({ mode: 'off', fixed: true });
    await dashboard.stop();
    await dashboard.start(['--auth', 'password']);
    expect(await isSignedIn()).toBe(401);
    expect((await signIn(dashboard, PASSWORD)).status).toBe(200);
    await dashboard.stop();

    // The people and sessions must not be where an agent works
    await mkdir(join(dashboard.home, '.git'));
    refused('is inside the Git repository', []);
    await writeFile(testInfo.outputPath('transcript.txt'), transcript.join('\n'));
  });
});

test.describe('the browser', () => {
  test.use({ args: [], permissions: ['clipboard-read', 'clipboard-write'] });

  test('from no login to a password, for two browsers that race for the link', async ({ page, dashboard, browser }, testInfo) => {
    await dashboard.addProject('shop');
    await page.goto('/settings/login');
    await expect(page.getByRole('link', { name: 'Access tokens' })).toHaveCount(0);
    await page.getByRole('radio', { name: 'Password' }).check();
    await expect(page.getByText('The dashboard locks right away.')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('1-choose.png') });
    await page.getByRole('button', { name: 'Turn on the password' }).click();
    await expect(page.getByRole('heading', { name: 'One step left' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('2-get-the-link.png') });

    // Nobody gets data now, and the sign-in has nothing to check yet
    expect((await call(dashboard.url, 'GET', '/api/projects/list')).status).toBe(401);
    expect((await signIn(dashboard, PASSWORD)).status).toBe(401);
    const link = `${dashboard.url}/setup#${codeIn(dashboard.log)}`;

    const contexts: BrowserContext[] = [await browser.newContext(), await browser.newContext()];
    const pages: Page[] = await Promise.all(contexts.map((context) => context.newPage()));
    const passwords = ['first browser wins', 'second browser wins'];
    await Promise.all(pages.map(async (racer, i) => {
      await racer.goto(link);
      await racer.getByLabel('Password', { exact: true }).fill(passwords[i]!);
    }));
    await pages[0]!.screenshot({ path: testInfo.outputPath('3-set-password.png') });
    await Promise.all(pages.map((racer) => racer.getByRole('button', { name: 'Set password' }).click()));
    const results = await Promise.all(pages.map(async (racer) => {
      const heading = racer.getByRole('heading', { level: 1 }).filter({ hasText: /Connect your agents|This link no longer works/ });
      return heading.innerText();
    }));
    expect([...results].sort()).toEqual(['Connect your agents', 'This link no longer works']);
    const winner = results.indexOf('Connect your agents');
    await writeFile(testInfo.outputPath('race.json'), JSON.stringify({ results, winner }, null, 1));
    const mine = pages[winner]!;
    await mine.screenshot({ path: testInfo.outputPath('4-connect-agents.png') });

    // The token goes straight into the setups
    await mine.getByLabel('Name of the agent').fill('Claude Code on my laptop');
    await mine.getByRole('button', { name: 'Create token' }).click();
    await expect(mine).toHaveURL(/\/connect$/);
    const command = await mine.locator('pre').first().innerText();
    const token = /swm_[\w-]{43}/.exec(command)![0];
    expect(command).toBe(`claude mcp add --scope user --transport http spec-workflow ${dashboard.url}/mcp --header "Authorization: Bearer ${token}"`);
    await mine.screenshot({ path: testInfo.outputPath('5-connect-with-token.png') });

    // The first tab was open before the login. The other password counts for nobody.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    const field = page.getByLabel('Password', { exact: true });
    await field.fill(passwords[1 - winner]!);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Wrong password.');
    await expect(field).toBeFocused();
    await page.getByText('Forgot the password?').click();
    await expect(page.getByText('--auth-link').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('6-wrong-password.png') });
    await field.fill(passwords[winner]!);
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(field).toHaveAttribute('type', 'text');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();

    // Signing out in one tab closes the live connection of the others in that browser
    const second = await page.context().newPage();
    await second.goto('/reviews');
    await expect(second.getByText('Connected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(second.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await Promise.all(contexts.map((context) => context.close()));
  });

  test('tokens: made, used, shown once and revoked', async ({ page, dashboard }, testInfo) => {
    await dashboard.stop();
    await dashboard.start(['--auth', 'password']);
    await page.goto(`/setup#${codeIn(dashboard.log)}`);
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Use at least 12 characters.');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page.getByRole('heading', { name: 'No project is connected yet' })).toBeVisible();
    await expect(page.getByText(`${dashboard.url}/mcp`)).toHaveCount(0);

    // Until there is a token, every setup shows where it goes. With one, every setup contains it.
    await page.getByRole('link', { name: 'Show the setup for my AI tool' }).click();
    const links = page.getByRole('navigation', { name: 'AI tools' }).getByRole('link');
    const tools = await links.allInnerTexts();
    const setups: Record<string, string> = {};
    const visit = async (wanted: string) => {
      for (const name of tools) {
        await links.getByText(name, { exact: true }).click();
        await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
        setups[name] = await page.locator('pre').first().innerText();
        if (name === 'Claude Desktop') expect(setups[name]).not.toContain('Bearer');
        else expect(setups[name], name).toContain(`Bearer ${wanted}`);
        if (setups[name]!.startsWith('{')) JSON.parse(setups[name]!);
      }
    };
    await visit('YOUR_TOKEN');
    await links.getByText('Cursor', { exact: true }).click();
    await expect(page.getByLabel('Name of the agent')).toHaveValue('Cursor');
    await page.getByRole('button', { name: 'Create token' }).click();
    await expect(page.getByText('The setup below contains the token “Cursor”.')).toBeVisible();
    const { headers } = JSON.parse(await page.locator('pre').first().innerText()).mcpServers['spec-workflow'];
    const token = headers.Authorization.replace('Bearer ', '') as string;
    await visit(token);
    await writeFile(testInfo.outputPath('setups.json'), JSON.stringify(setups, null, 1).replaceAll(token, 'swm_TOKEN'));

    // What an agent shows to its user when the token is missing
    expect((await call(dashboard.url, 'POST', '/register', {}, {})).body).toContain('needs a token');
    // Without the token the agent is refused, with it the agent works, and it can never decide
    await expect(connect(dashboard.url)).rejects.toThrow(/401|needs a token/);
    await expect(connect(dashboard.url, `swm_${'x'.repeat(43)}`)).rejects.toThrow(/401|needs a token/);
    const client = await connect(dashboard.url, token);
    const shop = join(dashboard.root, 'shop');
    const document = '.spec-workflow/specs/order-tracking/requirements.md';
    const answer = await client.callTool({ name: 'approvals', arguments: { projectPath: shop, action: 'request', title: 'Order tracking', filePath: document, type: 'document', category: 'spec', categoryName: 'order-tracking' } });
    expect(answer.isError).toBeFalsy();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 15_000 });
    const [{ projectId }] = await page.evaluate(() => fetch('/api/projects/list').then((reply) => reply.json()));
    const { id } = await dashboard.approval('shop', 'order-tracking');
    const approve = `/api/projects/${projectId}/approvals/${id}/approve`;
    for (const headers of [{}, { origin: dashboard.url }] as Record<string, string>[]) {
      const reply = await call(dashboard.url, 'POST', approve, { ...headers, authorization: `Bearer ${token}` }, {});
      expect([401, 403]).toContain(reply.status);
    }
    expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');

    await page.goto('/settings/tokens');
    await expect(page.getByText(token)).toHaveCount(0);
    const row = page.getByRole('row', { name: /Cursor/ });
    await expect(row).toContainText(`swm_…${token.slice(-4)}`);
    await expect(row).not.toContainText('Never');
    await page.getByRole('button', { name: 'New token' }).click();
    await page.getByLabel('Name of the agent').fill('Build server');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Token for “Build server”' })).toBeFocused();
    await page.getByRole('button', { name: 'Copy: Token' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^swm_[\w-]{43}$/);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: testInfo.outputPath(`tokens-${colorScheme}.png`) });
    }
    await page.getByRole('button', { name: 'Revoke Cursor' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click();
    await expect(row).toHaveCount(0);
    await expect(client.listTools()).rejects.toThrow();
    await client.close();

    await page.goto('/settings/login');
    await expect(page.getByText('--dashboard --auth off')).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
  });
});

test('wrong passwords wait longer each time, but not for a browser that is known', async ({ dashboard }) => {
  const cookie = await setPassword(dashboard);
  const device = cookie.split('; ').find((part) => part.includes('-device='))!;
  const guess = (headers = {}) => signIn(dashboard, 'not the password', headers);
  // All at once, as a program would do it
  const statuses = (await Promise.all(Array.from({ length: 12 }, () => guess()))).map(({ status }) => status);
  expect(statuses.filter((status) => status === 401)).toHaveLength(5);
  expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  const blocked = await signIn(dashboard, PASSWORD);
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(5);

  // A restart does not help the one who guesses
  await dashboard.stop();
  await dashboard.start();
  expect((await signIn(dashboard, PASSWORD)).status).toBe(429);
  expect((await signIn(dashboard, PASSWORD, { cookie: `${device}x` })).status).toBe(429);
  expect((await guess({ cookie: device })).status).toBe(401);
  expect((await signIn(dashboard, PASSWORD, { cookie: device })).status).toBe(200);

  // The command always gets the owner in, and ends the other sessions
  const isSignedIn = async (cookies: string) => (await call(dashboard.url, 'GET', '/api/auth/session', { cookie: cookies })).status;
  expect(await isSignedIn(cookie)).toBe(200);
  const older = dashboard.run(['--auth-link']);
  const newer = dashboard.run(['--auth-link']);
  expect(newer.code).toBe(0);
  const next = await setPassword(dashboard, newer.text, 'an entirely new password');
  expect(await isSignedIn(cookie)).toBe(401);
  expect(await isSignedIn(next)).toBe(200);
  for (const { text } of [older, newer]) {
    const again = await call(dashboard.url, 'POST', '/api/auth/link', { origin: dashboard.url }, { code: codeIn(text), password: PASSWORD });
    expect(again.status).toBe(410);
  }
  expect((await signIn(dashboard, PASSWORD)).status).toBe(401);
  expect((await signIn(dashboard, 'an entirely new password')).status).toBe(200);

  // A sign-in with the old password that is still running must not outlive the change, and its browsers are strangers again
  const old = 'an entirely new password';
  const known: string[] = [];
  while (known.length < 10) known.push(cookieOf(await signIn(dashboard, old)));
  const link = codeIn(dashboard.run(['--auth-link']).text);
  const during = known.map((browser) => signIn(dashboard, old, { cookie: browser.split('; ').find((part) => part.includes('-device='))! }));
  const changed = call(dashboard.url, 'POST', '/api/auth/link', { origin: dashboard.url }, { code: link, password: 'the last password of all' });
  expect((await changed).status).toBe(200);
  const sessions = (await Promise.all(during)).filter(({ status }) => status === 200).map(cookieOf);
  for (const session of [...known, ...sessions]) expect(await isSignedIn(session)).toBe(401);
  for (let i = 0; i < 6; i++) await guess({ cookie: known[i]! });
  expect((await guess({ cookie: known[7]! })).status).toBe(429);

  // None of it is written down
  await dashboard.stop();
  const audit = await readFile(join(dashboard.home, 'audit.log'), 'utf8');
  for (const secret of [PASSWORD, 'an entirely new password', 'not the password', codeIn(newer.text), next.split('; ')[0]!.split('=')[1]!]) {
    expect(audit + dashboard.log).not.toContain(secret);
  }
  const entries = audit.trim().split('\n').map((line) => JSON.parse(line) as { action: string; result: string; person?: string });
  expect(entries).toContainEqual(expect.objectContaining({ action: 'POST /api/auth/sign-in', result: 'denied' }));
  expect(entries).toContainEqual(expect.objectContaining({ action: 'POST /api/auth/link', result: 'success', person: 'admin' }));
});

test.describe('from outside', () => {
  test.use({ env: { SPEC_WORKFLOW_ALLOWED_HOSTS: 'specs.example.com,.trycloudflare.com' } });

  test('a tunnel needs HTTPS and its own origin, and the cookie is only for HTTPS', async ({ dashboard }) => {
    const tunnel = RECORDED['cloudflared, default']!;
    const { url } = dashboard;
    const post = (origin: string | undefined, host: string) =>
      call(url, 'POST', '/api/auth/sign-in', { ...tunnel, host, ...(origin && { origin }) }, { method: 'local', password: PASSWORD });
    expect(dashboard.log).toContain('https://specs.example.com/setup#');
    await setPassword(dashboard);

    const reply = await post(`https://${TUNNEL_NAME}`, TUNNEL_NAME);
    expect(reply.status).toBe(200);
    const cookies = reply.headers['set-cookie'] as string[];
    for (const cookie of cookies) expect(cookie).toMatch(/^__Host-swm-.*; Path=\/; HttpOnly; (Secure; SameSite=Strict|SameSite=Strict; Secure)$/);
    const cookie = cookieOf(reply);
    const read = (headers: Record<string, string>) => call(url, 'GET', '/api/auth/session', { ...tunnel, ...headers });
    expect((await read({ cookie })).status).toBe(200);
    expect((await read({ cookie })).headers['cache-control']).toBe('private, no-store');
    // The cookie of localhost has no protection against other sites below the same name
    expect((await read({ cookie: cookie.replaceAll('__Host-', '') })).status).toBe(401);

    expect((await post('https://somebody-else.trycloudflare.com', TUNNEL_NAME)).status).toBe(403);
    expect((await post('https://somebody-else.trycloudflare.com', 'localhost')).status).toBe(403);
    expect((await post(undefined, TUNNEL_NAME)).status).toBe(403);
    expect((await post(`http://${TUNNEL_NAME}`, TUNNEL_NAME)).status).toBe(426);
    expect((await post('http://192.168.1.20:5000', '192.168.1.20:5000')).status).toBe(426);
    expect((await post('https://trycloudflare.com', 'trycloudflare.com')).status).toBe(403);
    expect((await post('https://specs.example.com', 'localhost')).status).toBe(200);

    // Agents: on a name or on localhost, never on an address of the network
    const token = JSON.parse((await call(url, 'POST', '/api/auth/tokens', { ...tunnel, origin: `https://${TUNNEL_NAME}`, cookie }, { name: 'agent' })).body).token as string;
    const ask = (host: string) => call(url, 'POST', '/mcp', { host, authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    expect((await ask(TUNNEL_NAME)).status).toBe(200);
    expect((await ask('localhost')).status).toBe(200);
    expect((await ask('192.168.1.20:5000')).status).toBe(403);
  });

  test('the live connection needs the session and the origin', async ({ dashboard }) => {
    const cookie = await setPassword(dashboard);
    const upgrade = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' };
    const open = (headers: Record<string, string>) => call(dashboard.url, 'GET', '/ws', { ...upgrade, ...headers }).then(({ status }) => status);
    expect(await open({ cookie, origin: dashboard.url })).toBe(101);
    expect(await open({ cookie })).toBe(403);
    expect(await open({ cookie, origin: 'https://evil.example' })).toBe(403);
    expect(await open({ origin: dashboard.url })).toBe(401);
  });
});

test('the token of a reviewer opens only listed projects, and does not tell which folders exist', async ({ dashboard }) => {
  const cookie = await setPassword(dashboard);
  const headers = { cookie, origin: dashboard.url };
  await dashboard.addProject('shop', headers);
  await mkdir(join(dashboard.root, 'unlisted'));
  const { token } = JSON.parse((await call(dashboard.url, 'POST', '/api/auth/tokens', headers, { name: 'agent' })).body) as { token: string };
  const db = new DatabaseSync(join(dashboard.home, 'auth.db'), { timeout: 5000 });
  db.exec("UPDATE user SET role = 'reviewer'");
  db.close();
  const client = await connect(dashboard.url, token);
  const open = async (name: string) => {
    const { isError, content } = await client.callTool({ name: 'spec-workflow-guide', arguments: { projectPath: join(dashboard.root, name) } });
    return { isError: Boolean(isError), text: (content as { text: string }[])[0]!.text };
  };
  expect((await open('shop')).isError).toBe(false);
  const [exists, missing] = [await open('unlisted'), await open('missing')];
  expect(exists).toMatchObject({ isError: true, text: expect.stringContaining('only for projects in the list') });
  expect(missing).toEqual(exists);
  expect(await readdir(join(dashboard.root, 'unlisted'))).toEqual([]);
  await client.close();
});

test.describe('a stranger with many requests', () => {
  test.use({ env: { SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'true' } });

  test('does not keep the owner out', async ({ dashboard, page }) => {
    const statuses = [];
    for (let i = 0; i < 125; i++) statuses.push((await call(dashboard.url, 'GET', '/api/projects/list')).status);
    expect(statuses.at(-1)).toBe(429);
    await page.goto(`/setup#${codeIn(dashboard.log)}`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Connect your agents' })).toBeVisible();
  });
});

test('a project cannot contain the login, and a password that is too long keeps the link', async ({ dashboard }) => {
  const tooLong = await call(dashboard.url, 'POST', '/api/auth/link', { origin: dashboard.url }, { code: codeIn(dashboard.log), password: '\u{1F600}'.repeat(70) });
  expect(tooLong.status).toBe(400);
  const headers = { origin: dashboard.url, cookie: await setPassword(dashboard) };
  // On a disk that ignores the case, another spelling is the same folder. On others, it does not exist.
  for (const projectPath of [dashboard.root, dashboard.root.toUpperCase()]) {
    const reply = await call(dashboard.url, 'POST', '/api/projects/add', headers, { projectPath });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatch(/the login of the dashboard is stored in it|Folder not found/);
  }
  await dashboard.stop();
  await dashboard.start();
});

test('an agent over stdio cannot make the login part of a project either', async ({ dashboard }) => {
  const entry = join(import.meta.dirname, '..', 'dist', 'cli.js');
  const ask = async (folder: string) => {
    const client = new Client({ name: 'e2e', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry, folder], env: { ...process.env, SPEC_WORKFLOW_HOME: dashboard.home } as Record<string, string>, stderr: 'ignore' }));
    const answer = await client.callTool({ name: 'spec-workflow-guide', arguments: {} }).then(({ isError, content }) => (isError ? JSON.stringify(content) : 'works'));
    await client.close();
    return answer;
  };
  expect(await ask(join(dashboard.root, 'shop'))).toBe('works');
  expect(await ask(dashboard.root)).toContain('the login of the dashboard is stored in it');
  await dashboard.stop();
  await dashboard.start();

  // Without a login, nothing is in the way, also when there was one before
  await dashboard.stop();
  await dashboard.start(['--auth', 'off']);
  expect(await ask(dashboard.root)).toBe('works');
  await dashboard.stop();
  const again = dashboard.run(['--dashboard', '--no-open', '--port', String(await freePort()), '--auth', 'password']);
  expect(again.code).toBe(REFUSED);
  expect(again.text).toContain('remove that project under Projects');
});

test('unsaved text survives the end of the session, and signing out asks first', async ({ page, dashboard }, testInfo) => {
  const cookie = await setPassword(dashboard);
  await dashboard.addProject('shop', { cookie, origin: dashboard.url });
  const signInHere = async () => {
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.keyboard.press('Enter');
  };
  await page.goto('/specs/gift-cards/requirements');
  await signInHere();
  await page.getByRole('button', { name: 'Edit' }).click();
  const field = page.getByRole('textbox', { name: 'Markdown of Requirements' });
  await field.press('ControlOrMeta+a');
  await field.pressSequentially('My own words');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Keep editing' }).click();
  await expect(field).toHaveValue('My own words');

  const db = new DatabaseSync(join(dashboard.home, 'auth.db'), { timeout: 5000 });
  db.exec('DELETE FROM session');
  db.close();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your unsaved text is still there.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  // Once the focus has left the dialog, the browser closes it with Escape and asks nobody
  for (let i = 0; i < 10 && !(await page.evaluate(() => document.activeElement === document.body)); i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
  await expect(page.locator('dialog:modal').getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('session-ended.png') });
  await signInHere();
  await expect(field).toBeVisible();
  await expect(field).toHaveValue('My own words');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => dashboard.read('shop', 'specs/gift-cards/requirements.md')).toContain('My own words');

  await field.press('ControlOrMeta+a');
  await field.pressSequentially('To be thrown away');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(field).toHaveCount(0);
});

test.describe('a login that is turned on in another tab', () => {
  test.use({ args: [] });

  test('keeps the text, and gives it back once the password is set there', async ({ page, dashboard }) => {
    await dashboard.addProject('shop');
    await page.goto('/specs/gift-cards/requirements');
    await page.getByRole('button', { name: 'Edit' }).click();
    const field = page.getByRole('textbox', { name: 'Markdown of Requirements' });
    await field.press('ControlOrMeta+a');
    await field.pressSequentially('My own words');

    const other = await page.context().newPage();
    await other.goto('/settings/login');
    await other.getByRole('radio', { name: 'Password' }).check();
    await other.getByRole('button', { name: 'Turn on the password' }).click();
    await expect(page.getByRole('heading', { name: 'One step left' })).toBeVisible();
    // Until this tab has stopped asking by itself
    await page.waitForTimeout(3_000);
    await other.goto(`/setup#${codeIn(dashboard.log)}`);
    await other.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await other.keyboard.press('Enter');
    await expect(other.getByRole('heading', { name: 'Connect your agents' })).toBeVisible();
    // Playwright gives every tab the focus all the time, so this says what a browser says when somebody comes back
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(page.getByRole('heading', { name: 'One step left' })).toHaveCount(0);
    await expect(field).toHaveValue('My own words');
  });
});

test.describe('the folder and the log', () => {
  test.use({ args: [] });
  test.skip(process.platform === 'win32', 'Windows has no such permissions');

  test('the shared folder belongs to its owner, and log entries stay short', async ({ dashboard }) => {
    await dashboard.stop();
    await rm(dashboard.home, { recursive: true });
    // The default folder, in a home directory of its own
    const user = join(dashboard.root, 'user');
    const folder = join(user, '.spec-workflow-mcp');
    await mkdir(folder, { recursive: true });
    await chmod(folder, 0o755);
    Object.assign(dashboard.env, { HOME: user, SPEC_WORKFLOW_HOME: '' });
    await dashboard.start();
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
    await call(dashboard.url, 'GET', `/${'x'.repeat(8000)}`, { 'user-agent': 'y'.repeat(4000) });
    await dashboard.stop();
    const log = await readFile(join(folder, 'audit.log'), 'utf8');
    expect(log).toContain('/xxx');
    expect(log.length).toBeLessThan(10_000);

    // Full for today: no more about files of the page, also those that do not exist
    await writeFile(join(folder, 'audit.log'), `${'-'.repeat(99)}\n`.repeat(510_000));
    await dashboard.start();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const { size } = await stat(join(folder, 'audit.log'));
    for (const path of ['/favicon.svg', '/none.png', '/none?x']) await call(dashboard.url, 'GET', path);
    await dashboard.stop();
    expect((await stat(join(folder, 'audit.log'))).size - size).toBe(0);

    Object.assign(dashboard.env, { SPEC_WORKFLOW_HOME: join(dashboard.root, 'new') });
    await dashboard.start();
    expect((await stat(join(dashboard.root, 'new'))).mode & 0o777).toBe(0o700);
  });
});
