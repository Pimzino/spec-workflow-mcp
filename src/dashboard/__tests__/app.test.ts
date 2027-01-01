import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import net from 'net';
import { join } from 'path';
import { getSecurityConfig } from '../../core/security-utils.js';
import { Auth } from '../access.js';
import { buildApp } from '../app.js';
import { JobScheduler } from '../job-scheduler.js';
import { ProjectManager } from '../project-manager.js';
import { validateAndCheckPort } from '../utils.js';
import { getRunningVersion } from '../version.js';
import { WebSocketHub } from '../websocket-hub.js';
import { DashboardHarness } from './dashboard-harness.js';

let dashboard: DashboardHarness | undefined;
let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => { log = vi.spyOn(console, 'error').mockImplementation(() => {}); });

afterEach(async () => {
  await dashboard?.stop();
  dashboard = undefined;
  vi.restoreAllMocks();
});

describe('versions', () => {
  it('starts without waiting for npm and reports the newest version later', async () => {
    let answer: (response: unknown) => void = () => {};
    dashboard = await DashboardHarness.start(() => new Promise(resolve => { answer = resolve; }));
    const info = async () => (await dashboard!.send('GET', `${dashboard!.base}/info`)).body;
    expect(await info()).toMatchObject({ version: getRunningVersion(), latestVersion: null });
    expect(getRunningVersion()).toMatch(/^\d+\.\d+\.\d+/);
    answer({ ok: true, json: async () => ({ version: '99.1.0' }) });
    await vi.waitFor(async () => expect(await info()).toMatchObject({ version: getRunningVersion(), latestVersion: '99.1.0' }));
  });

  it('works offline', async () => {
    dashboard = await DashboardHarness.start(async () => { throw new Error('offline'); });
    expect((await dashboard.send('GET', `${dashboard.base}/info`)).body.latestVersion).toBeNull();
  });
});

describe('errors', () => {
  it('do not show internal details', async () => {
    dashboard = await DashboardHarness.start();
    await dashboard.write('specs/demo/tasks.md', '- [ ] 1. First\n');
    const open = fs.open;
    vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('tasks.md')) throw Object.assign(new Error('EIO: /secret/path'), { code: 'EIO' });
      return open(...args);
    });
    const reply = await dashboard.send('GET', `${dashboard.base}/specs/demo/tasks/progress`);
    expect(reply).toMatchObject({ status: 500, body: { error: 'Internal server error' } });
    expect(log.mock.calls.flat().join(' ')).toContain('EIO');
  });

  it('have one format, also for bad JSON, unknown addresses and unknown approvals', async () => {
    dashboard = await DashboardHarness.start();
    const { fetch, port, base, send } = dashboard;
    const bad = await fetch(`http://127.0.0.1:${port}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    expect([bad.status, await bad.json()]).toEqual([400, { error: expect.any(String) }]);
    expect(await send.call(dashboard, 'GET', '/api/nothing')).toMatchObject({ status: 404, body: { error: 'Not found' } });
    expect(await send.call(dashboard, 'POST', `${base}/approvals/none/approve`, {})).toMatchObject({ status: 404, body: { error: 'Approval none not found' } });
    expect((await send.call(dashboard, 'POST', `${base}/approvals/none/approve`, { response: 5 })).status).toBe(400);
  });

  it('are given for folders that do not exist', async () => {
    dashboard = await DashboardHarness.start();
    expect((await dashboard.send('POST', '/api/projects/add', { projectPath: join(dashboard.root, 'none') })).status).toBe(400);
    expect((await dashboard.send('GET', '/api/projects/list')).body).toHaveLength(1);
  });

  it('are given when a log is added to a spec that does not exist', async () => {
    dashboard = await DashboardHarness.start();
    const body = { taskId: '1', summary: '', filesModified: [], filesCreated: [], statistics: { linesAdded: 0, linesRemoved: 0, filesChanged: 0 }, artifacts: {} };
    expect((await dashboard.send('POST', `${dashboard.base}/specs/none/implementation-log`, body)).status).toBe(404);
    expect((await dashboard.send('GET', `${dashboard.base}/specs`)).body).toEqual([]);
  });
});

it('accepts long names in other scripts', async () => {
  dashboard = await DashboardHarness.start();
  const name = 'ユーザー認証とアカウント管理の再設計';
  await dashboard.write(`specs/${name}/requirements.md`, '# x');
  expect((await dashboard.send('POST', `${dashboard.base}/specs/${encodeURIComponent(name)}/archive`, {})).status).toBe(200);
});

it('keeps every change when tasks are updated at the same time', async () => {
  dashboard = await DashboardHarness.start();
  const ids = Array.from({ length: 12 }, (_, index) => index + 1);
  await dashboard.write('specs/demo/tasks.md', ids.map(id => `- [ ] ${id}. Task\n`).join(''));
  await Promise.all(ids.map(id => dashboard!.send('PUT', `${dashboard!.base}/specs/demo/tasks/${id}/status`, { status: 'completed' })));
  expect(await fs.readFile(dashboard.workflowPath('specs/demo/tasks.md'), 'utf-8')).toBe(ids.map(id => `- [x] ${id}. Task\n`).join(''));
});

describe('pages of the UI', () => {
  it('get index.html, everything else does not', async () => {
    dashboard = await DashboardHarness.start();
    const publicDir = join(dashboard.root, 'public');
    await fs.mkdir(publicDir);
    await fs.writeFile(join(publicDir, 'index.html'), '<title>UI</title>');
    await fs.writeFile(join(publicDir, 'app.js'), 'code');
    const projects = new ProjectManager();
    const hub = new WebSocketHub(projects);
    const app = await buildApp({
      projects, hub, publicDir, jobs: new JobScheduler(projects), port: 5000, allowedHosts: [], inContainer: false,
      auth: await Auth.open({ mode: 'off', fixed: false }, 5000), url: 'http://localhost:5000',
      security: getSecurityConfig({ rateLimitEnabled: false, auditLogEnabled: false })
    });
    const html = { host: 'localhost', accept: 'text/html,application/xhtml+xml' };
    for (const url of ['/', '/approvals?id=approval_1', '/logs?spec=demo&task=1.2', '/apiary', '/specs/demo']) {
      const reply = await app.inject({ url, headers: html });
      expect([url, reply.statusCode, reply.body]).toEqual([url, 200, '<title>UI</title>']);
      expect(reply.headers['content-security-policy']).toContain("default-src 'self'");
    }
    expect((await app.inject({ url: '/app.js', headers: html })).body).toBe('code');
    for (const url of ['/api', '/api/none', '/ws/none', '/api?x']) {
      expect((await app.inject({ url, headers: html })).statusCode, url).toBe(404);
    }
    expect((await app.inject({ url: '/assets/none.js', headers: { host: 'localhost', accept: '*/*' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/approvals', headers: html })).statusCode).toBe(404);
    expect((await app.inject({ url: '/approvals', headers: { ...html, host: 'evil.example' } })).statusCode).toBe(403);
    await hub.close();
    await app.close();
  });
});

describe('rate limit', () => {
  it('counts requests to the API, not the files of the UI', async () => {
    dashboard = await DashboardHarness.start(undefined, { rateLimitEnabled: true, rateLimitPerMinute: 3 });
    for (let index = 0; index < 10; index++) expect((await dashboard.send('GET', '/favicon.svg')).status).toBe(200);
    const statuses = [];
    for (let index = 0; index < 4; index++) statuses.push((await dashboard.send('GET', '/api/projects/list')).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    await expect(dashboard.connect()).rejects.toThrow('429');
  });
});

describe('shutdown', () => {
  it('does not wait for a refused WebSocket', async () => {
    dashboard = await DashboardHarness.start(undefined, { rateLimitEnabled: true, rateLimitPerMinute: 1 });
    await dashboard.send('GET', '/api/projects/list');
    const socket = net.connect(dashboard.port, '127.0.0.1');
    socket.write(['GET /ws HTTP/1.1', `Host: 127.0.0.1:${dashboard.port}`, 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', ''].join('\r\n'));
    expect(String(await new Promise(resolve => socket.once('data', resolve)))).toContain('429');
    const started = Date.now();
    await dashboard.server.stop();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('takes less than 2 seconds with a tab that no longer answers and a request without an end', async () => {
    dashboard = await DashboardHarness.start();
    const open = async (lines: string[]) => {
      const socket = net.connect(dashboard!.port, '127.0.0.1');
      socket.on('error', () => {});
      socket.write([...lines, '', ''].join('\r\n'));
      return socket;
    };
    const host = `Host: 127.0.0.1:${dashboard.port}`;
    const tab = await open([`GET /ws?projectId=${dashboard.projectId} HTTP/1.1`, host, 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==']);
    await new Promise(resolve => tab.once('data', resolve));
    tab.pause();
    const slow = await open(['POST /api/jobs HTTP/1.1', host, 'Content-Type: application/json', 'Content-Length: 1000']);
    await new Promise(resolve => setTimeout(resolve, 100));

    const started = Date.now();
    await dashboard.server.stop();
    expect(Date.now() - started).toBeLessThan(2000);
    tab.destroy();
    slow.destroy();
  });

  it('asks open tabs to connect again', async () => {
    dashboard = await DashboardHarness.start();
    const { socket } = await dashboard.connect();
    const code = new Promise(resolve => socket.on('close', resolve));
    await dashboard.server.stop();
    expect(await code).toBe(1012);
  });
});

it('names a way out when the port is in use', async () => {
  const other = net.createServer();
  const port = await new Promise<number>(resolve => other.listen(0, '127.0.0.1', () => resolve((other.address() as net.AddressInfo).port)));
  const error = await validateAndCheckPort(port, '127.0.0.1').catch(reason => reason as Error);
  other.close();
  expect(error?.message).toContain(`Port ${port} is already in use`);
  expect(error?.message).toContain('Choose another one with --port');
  expect(error?.message).not.toContain('omit');
});
