#!/usr/bin/env node
// Usage: node containers/test-docker.mjs   (needs Docker, and `npm ci && npm run build` first)
// Builds both images, then lets real agents on this computer work with the container, over stdio and HTTP.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const PORT = '5055';
const PREBUILT = 'spec-workflow-mcp-prebuilt-test';
const OWN = 'spec-workflow-test-own';
const repo = fileURLToPath(new URL('..', import.meta.url));
// Docker Desktop shares the home folder with containers, but not always the temporary folder
const root = mkdtempSync(join(homedir(), '.spec-workflow-docker-test-'));
const project = join(root, 'projects', 'shop');
const worktree = join(root, 'projects', 'shop-worktree');
const state = join(root, '.spec-workflow-mcp');
const document = '.spec-workflow/specs/checkout/requirements.md';
const url = `http://localhost:${PORT}`;

// Docker looks for its settings and plugins below HOME, which the Compose file uses for the shared folder
const DOCKER_CONFIG = process.env.DOCKER_CONFIG ?? join(homedir(), '.docker');
const composeEnv = { ...process.env, DOCKER_CONFIG, HOME: root, HOST_PROJECT_ROOT: join(root, 'projects'), DASHBOARD_PORT: PORT };
const compose = (...args) =>
  execFileSync('docker', ['compose', '-p', 'spec-workflow-test', '-f', 'containers/docker-compose.yml', ...args], { cwd: repo, env: composeEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

async function waitFor(what, check) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const result = await Promise.resolve().then(check).catch(() => null);
    if (result) {
      console.log(`ok: ${what}`);
      return result;
    }
    await sleep(500);
  }
  throw new Error(`Timed out: ${what}`);
}

const get = async (path) => {
  const response = await fetch(url + path);
  assert.equal(response.status, 200, path);
  return response;
};

let client, overHttp;
try {
  mkdirSync(join(project, '.spec-workflow', 'specs', 'checkout'), { recursive: true });
  mkdirSync(state);
  writeFileSync(join(project, document), '# Requirements\n\nPay by card.\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: project });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'first');
  git('worktree', 'add', '-q', worktree);

  // The user in the container has the id 1000, which may not be the id of the user here
  spawnSync('chmod', ['-R', 'a+rwX', root]);
  process.umask(0);

  compose('up', '--build', '--detach');
  await waitFor('the dashboard answers', async () => (await get('/api/test')).json());
  const page = await get('/');
  assert.equal(page.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(await page.text(), /<script[^>]+src=/);
  await get('/api/changelog/2.2.7');
  assert.equal(compose('exec', '-T', 'spec-workflow-mcp', 'whoami').trim(), 'node');
  console.log('ok: the page and the changelog are served, and the container does not run as root');

  client = new Client({ name: 'docker-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [join(repo, 'dist', 'cli.js'), project],
    env: { ...process.env, SPEC_WORKFLOW_HOME: state },
    stderr: 'inherit'
  }));
  const approvals = async (args) => (await client.callTool({ name: 'approvals', arguments: args })).content[0].text;

  const { projectId } = await waitFor('the dashboard shows the project', async () => (await (await get('/api/projects/list')).json())[0]);
  const request = await approvals({ action: 'request', title: 'Checkout', filePath: document, type: 'document', category: 'spec', categoryName: 'checkout' });
  assert.ok(request.includes(`${url}/approvals`), `The agent gets no link to the dashboard:\n${request}`);
  console.log('ok: the agent finds the dashboard in the container');

  const [approval] = await waitFor('the dashboard shows the review', async () => {
    const pending = await (await get(`/api/projects/${projectId}/approvals`)).json();
    return pending.length > 0 && pending;
  });
  const { content } = await (await get(`/api/projects/${projectId}/approvals/${approval.id}/content`)).json();
  assert.match(content, /Pay by card/);
  const decision = await fetch(`${url}/api/projects/${projectId}/approvals/${approval.id}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ response: 'Fine' })
  });
  assert.equal(decision.status, 200);
  assert.match(await approvals({ action: 'status', approvalId: approval.id }), /"status":"approved"/);
  console.log('ok: the agent receives the decision');

  overHttp = new Client({ name: 'docker-test-http', version: '1.0.0' });
  await overHttp.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
  const status = async projectPath => JSON.parse((await overHttp.callTool({ name: 'spec-status', arguments: { projectPath, specName: 'checkout' } })).content[0].text);
  for (const path of [project, worktree]) assert.equal((await status(path)).projectContext?.workflowRoot, `${project}/.spec-workflow`);
  assert.deepEqual(readdirSync(worktree), ['.git']);
  const outside = await status(repo);
  assert.equal(outside.success, false);
  assert.match(outside.message, /does not exist/);
  await waitFor('the dashboard shows the worktree', async () => (await (await get('/api/projects/list')).json()).some(({ projectPath }) => projectPath === worktree));
  console.log('ok: an agent over HTTP uses the paths of this computer, also in a worktree');

  execFileSync('docker', ['build', '-q', '-f', 'containers/Dockerfile.prebuilt', '-t', PREBUILT, '.'], { cwd: repo, stdio: 'inherit' });
  const refused = spawnSync('docker', ['run', '--rm', PREBUILT], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(refused.status, 78);
  assert.match(refused.stderr, /It listens on 0\.0\.0\.0/);
  // What it says for a container that only this computer uses
  assert.match(refused.stderr, /-p 127\.0\.0\.1:5000:5000, and set SPEC_WORKFLOW_PUBLISHED_ADDRESS=127\.0\.0\.1/);
  assert.match(refused.stderr, /With --network host, set SPEC_WORKFLOW_BIND_ADDRESS=127\.0\.0\.1/);
  for (const [what, ...args] of [
    ['its port is open only here', '-p', '127.0.0.1:5056:5000', '-e', 'SPEC_WORKFLOW_PUBLISHED_ADDRESS=127.0.0.1'],
    ['it listens only here, in the network of this computer', '--network', 'host', '-e', 'DASHBOARD_PORT=5056', '-e', 'SPEC_WORKFLOW_BIND_ADDRESS=127.0.0.1']
  ]) {
    execFileSync('docker', ['run', '--rm', '--detach', '--name', OWN, ...args, PREBUILT]);
    await waitFor(`a container of your own starts without a login when ${what}`, async () => (await fetch('http://127.0.0.1:5056/api/projects/list')).status === 200);
    execFileSync('docker', ['stop', OWN]);
    await waitFor('it is gone', () => spawnSync('docker', ['inspect', OWN]).status !== 0);
  }
  const packages = Number(execFileSync('docker', ['run', '--rm', '--entrypoint', 'sh', PREBUILT, '-c', 'ls -d /app/node_modules/vite /app/node_modules/react /app/node_modules/vitest 2>/dev/null | wc -l'], { encoding: 'utf8' }));
  assert.equal(packages, 0, 'development tools are in the image');
  console.log('ok: the prebuilt image starts, refuses to run without a login, and has no development tools');

  // The same folder, now with a login. The link is in the log of the container.
  composeEnv.SPEC_WORKFLOW_AUTH = 'password';
  composeEnv.DASHBOARD_HOST = '0.0.0.0';
  compose('up', '--detach');
  await waitFor('nobody gets data before the password is set', async () => (await fetch(`${url}/api/projects/list`)).status === 401);
  await waitFor('the log has the link', () => /\/setup#/.test(compose('logs')));
  const link = compose('exec', '-T', 'spec-workflow-mcp', 'sh', '-c', 'node /app/dist/index.js --auth-link 2>&1');
  const headers = { origin: url, 'content-type': 'application/json' };
  const code = /setup#([\w-]+)/.exec(link)[1];
  const signedIn = await fetch(`${url}/api/auth/link`, { method: 'POST', headers, body: JSON.stringify({ code, password: 'a password for docker' }) });
  assert.equal(signedIn.status, 200);
  const cookie = signedIn.headers.getSetCookie().map(line => line.split(';')[0]).join('; ');
  const { token } = await (await fetch(`${url}/api/auth/tokens`, { method: 'POST', headers: { ...headers, cookie }, body: '{"name":"docker","password":"a password for docker"}' })).json();
  const withToken = new Client({ name: 'docker-test-token', version: '1.0.0' });
  await withToken.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  assert.equal((await withToken.listTools()).tools.length, 5);
  console.log('ok: with a login, the command in the container gives the link, and an agent works with a token');

  // From one password to accounts. The agent goes on, and the command makes a link for one person.
  composeEnv.SPEC_WORKFLOW_AUTH = 'accounts';
  composeEnv.SPEC_WORKFLOW_ALLOWED_HOSTS = 'specs.example.com';
  compose('up', '--detach');
  const first = await waitFor('the log has the link for the first account', () => /create the first account[\s\S]*?setup#([\w-]+)/.exec(compose('logs'))?.[1]);
  const account = { code: first, name: 'Priya Shah', username: 'priya', password: 'a password for docker' };
  const post = async (path, body) => (await fetch(`${url}/api/auth/${path}`, { method: 'POST', headers, body: JSON.stringify(body) })).status;
  assert.equal(await post('link', account), 200);
  assert.equal((await withToken.listTools()).tools.length, 5);
  const again = compose('exec', '-T', 'spec-workflow-mcp', 'sh', '-c', 'node /app/dist/index.js --auth-link priya 2>&1');
  assert.equal(await post('link/person', { code: /setup#([\w-]+)/.exec(again)[1] }), 200);
  // The company login, as far as it goes without a provider: its library is in the image, and the address comes from .env
  const session = (await fetch(`${url}/api/auth/sign-in`, { method: 'POST', headers, body: JSON.stringify({ method: 'local', username: 'priya', password: account.password }) })).headers.getSetCookie().map(line => line.split(';')[0]).join('; ');
  const provider = { kind: 'keycloak', issuer: 'https://login.acme.invalid/realms/acme', clientId: 'x', secret: 'x', name: 'Acme', claim: 'groups', password: account.password };
  const tested = await fetch(`${url}/api/auth/sso/settings/test`, { method: 'POST', headers: { ...headers, cookie: session }, body: JSON.stringify(provider) });
  assert.deepEqual(await tested.json(), { problem: 'down' });
  console.log('ok: the company login asks its provider from inside the container');
  // Active Directory with a real domain controller, which the container finds by its name as in the network of a company
  const domain = join(root, 'domain');
  execFileSync(join(repo, 'e2e', 'helpers', 'start-domain-controller.sh'), [domain, '--network', 'spec-workflow-test_default', '--network-alias', 'dc1.corp.example'], { stdio: ['ignore', 'inherit', 'inherit'] });
  const samba = (...args) => execFileSync('docker', ['exec', 'spec-workflow-dc', 'samba-tool', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  for (const person of ['svc-specs', 'tberg']) samba('user', 'create', person, 'Windows-Passw0rd-1');
  samba('group', 'add', 'Product Team');
  samba('group', 'addmembers', 'Product Team', 'tberg');
  const ask = async (method, path, body) => (await fetch(`${url}/api/auth/${path}`, { method, headers: { ...headers, cookie: session }, body: JSON.stringify(body) })).json();
  const connection = { servers: ['dc1.corp.example'], account: 'svc-specs@corp.example', secret: 'Windows-Passw0rd-1', password: account.password };
  assert.deepEqual(await ask('POST', 'ad/settings/test', connection), { problem: 'untrusted', server: 'dc1.corp.example', issuer: 'Corp Test Root CA' });
  const { tested: connected, ...found } = await ask('POST', 'ad/settings/test', { ...connection, certificate: readFileSync(join(domain, 'ca.pem')).toString('base64') });
  assert.equal(found.domain, 'corp.example', JSON.stringify(found));
  const [group] = await ask('POST', 'ad/settings/groups', { name: 'Product', tested: connected });
  assert.deepEqual(await ask('PUT', 'ad/settings', { tested: connected, roles: [{ ...group, role: 'reviewer' }], maxTries: 4, password: account.password }), { success: true });
  assert.equal(await post('sign-in', { method: 'ad', username: 'tberg', password: 'Windows-Passw0rd-1' }), 200);
  assert.equal(await post('sign-in', { method: 'ad', username: 'tberg', password: 'wrong' }), 401);
  console.log('ok: somebody of a Windows domain signs in to the container');

  await withToken.close();
  // A choice that was left over in .env does not remove the people
  composeEnv.SPEC_WORKFLOW_AUTH = 'password';
  compose('up', '--detach');
  await waitFor('a password does not replace accounts by accident', () => /this dashboard has accounts for several people/.test(compose('logs')));
  console.log('ok: with accounts, the container has a first admin, and the command makes a link for one person');
} catch (error) {
  try { console.error(compose('logs', '--tail', '80')); } catch { /* not started */ }
  throw error;
} finally {
  await client?.close();
  await overHttp?.close();
  spawnSync('docker', ['rm', '--force', '--volumes', 'spec-workflow-dc', OWN]);
  // Files of the container belong to another user, so the container removes them
  try { compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'spec-workflow-mcp', '-c', 'rm -rf /projects/* /home/node/.spec-workflow-mcp/*'); } catch { /* not built */ }
  try { compose('down'); } catch { /* not started */ }
  spawnSync('docker', ['image', 'rm', PREBUILT]);
  rmSync(root, { recursive: true, force: true });
}
