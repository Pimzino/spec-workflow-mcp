import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'child_process';
import { promises as fs } from 'fs';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { toDashboardUrl } from '../../dashboard/utils.js';
import { DASHBOARD_TEST_MESSAGE, DashboardSessionManager } from '../dashboard-session.js';
import { SPEC_WORKFLOW_HOME_ENV } from '../global-dir.js';
import { identifyProcess } from '../process-identity.js';

const originalHome = process.env[SPEC_WORKFLOW_HOME_ENV];
const NOBODY = 'http://127.0.0.1:1';
let home: string;
let server: Server;
let url: string;
let message: string;

const manager = () => new DashboardSessionManager();
const write = (session: object) => fs.writeFile(join(home, 'activeSession.json'), JSON.stringify({ url, port: 5000, startedAt: '', ...session }));
const isKept = () => fs.access(join(home, 'activeSession.json')).then(() => true, () => false);
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;

beforeEach(async () => {
  home = await fs.mkdtemp(join(tmpdir(), 'specwf-session-'));
  process.env[SPEC_WORKFLOW_HOME_ENV] = home;
  message = DASHBOARD_TEST_MESSAGE;
  server = createServer((_request, response) => {
    if (message !== 'silence') response.end(JSON.stringify({ message }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  if (originalHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
  else process.env[SPEC_WORKFLOW_HOME_ENV] = originalHome;
  await fs.rm(home, { recursive: true, force: true });
});

describe('dashboard session', () => {
  it('is found while the dashboard runs here, and forgotten by it', async () => {
    await manager().registerDashboard(NOBODY, 5000, process.pid);
    expect(await manager().getDashboardSession()).toMatchObject({ url: NOBODY, pid: process.pid });
    await manager().unregisterDashboard();
    expect(await isKept()).toBe(false);
  });

  it('is removed when its process is gone here', async () => {
    await write(identifyProcess(deadPid()));
    expect(await manager().getDashboardSession()).toBeNull();
    expect(await isKept()).toBe(false);
  });

  it.each([
    ['in a container', () => ({ ...identifyProcess(deadPid()), host: 'container' })],
    ['of an older version', () => ({ pid: deadPid() })]
  ])('%s is asked at its address and never removed', async (_where, identify) => {
    await write(identify());
    expect(await manager().getDashboardSession()).toMatchObject({ url });
    for (message of ['something else', 'silence']) expect(await manager().getDashboardSession()).toBeNull();
    await write({ ...identify(), url: NOBODY });
    expect(await manager().getDashboardSession()).toBeNull();
    expect(await isKept()).toBe(true);
  });

  it.each(['container', 'here', 'an older version'])('from %s cannot name an address that no dashboard writes', async where => {
    const identity = where === 'container' ? { ...identifyProcess(deadPid()), host: 'container' } : where === 'here' ? identifyProcess() : { pid: process.pid };
    const requests: string[] = [];
    server.on('request', request => requests.push(request.url ?? ''));
    const { port } = server.address() as AddressInfo;
    for (const address of [
      `${url}/shutdown?now=1&x=`, `${url}/#x`, `http://user:secret@127.0.0.1:${port}`, `http://example.com:${port}`,
      `https://127.0.0.1:${port}`, `data:application/json,${JSON.stringify({ message: DASHBOARD_TEST_MESSAGE })}#`, 'nonsense', 5000
    ]) {
      await write({ ...identity, url: address });
      expect(await manager().getDashboardSession()).toBeNull();
    }
    expect(requests).toEqual([]);
  });

  it('does not follow a redirect to another address', async () => {
    const redirect = createServer((_request, response) => response.writeHead(302, { location: `${url}/api/test` }).end());
    await new Promise<void>(resolve => redirect.listen(0, '127.0.0.1', resolve));
    await write({ ...identifyProcess(deadPid()), host: 'container', url: `http://127.0.0.1:${(redirect.address() as AddressInfo).port}` });
    expect(await manager().getDashboardSession()).toBeNull();
    redirect.closeAllConnections();
    await new Promise(resolve => redirect.close(resolve));
  });

  it('of another dashboard survives when this one stops', async () => {
    await write({ ...identifyProcess(), host: 'container' });
    await manager().unregisterDashboard();
    expect(await isKept()).toBe(true);
  });
});

it.each([
  ['127.0.0.1', 'http://localhost:5000'], ['0.0.0.0', 'http://localhost:5000'], ['::', 'http://localhost:5000'],
  ['localhost', 'http://localhost:5000'], ['::1', 'http://localhost:5000'], ['127.0.1.1', 'http://127.0.1.1:5000'],
  ['192.168.1.5', 'http://192.168.1.5:5000'], ['fd00::1', 'http://[fd00::1]:5000']
])('a dashboard on %s is opened at %s', (address, expected) => {
  expect(toDashboardUrl(address, 5000)).toBe(expected);
});
