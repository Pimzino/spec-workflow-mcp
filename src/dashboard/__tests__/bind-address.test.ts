import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import dns from 'dns';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DashboardSessionManager } from '../../core/dashboard-session.js';
import { SPEC_WORKFLOW_HOME_ENV } from '../../core/global-dir.js';
import { saveMode } from '../auth-choice.js';
import { MultiProjectDashboardServer } from '../multi-server.js';
import { freePort } from '../../__tests__/free-port.js';

const originalHome = process.env[SPEC_WORKFLOW_HOME_ENV];
let home: string;

beforeEach(async () => {
  home = await fs.mkdtemp(join(tmpdir(), 'specwf-bind-'));
  process.env[SPEC_WORKFLOW_HOME_ENV] = home;
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (originalHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
  else process.env[SPEC_WORKFLOW_HOME_ENV] = originalHome;
  await fs.rm(home, { recursive: true, force: true });
});

it('is found by agents when it listens on a host name, and forgotten when it stops', async () => {
  vi.spyOn(dns.promises, 'lookup').mockImplementation(async () => ({ address: '127.0.0.1', family: 4 }) as any);
  const port = await freePort();
  await saveMode('password');
  const server = new MultiProjectDashboardServer({
    port, autoOpen: false, bindAddress: 'my-pc', auth: 'password', security: { auditLogEnabled: false }
  });

  const url = await server.start();
  expect(await new DashboardSessionManager().getDashboardSession()).toMatchObject({ url });
  expect((await fetch(`${url}/api/test`)).status).toBe(200);

  await server.stop();
  expect(await fs.readdir(home)).not.toContain('activeSession.json');
});

it.each(['my-pc', '127.lan.example', '127.0.0.1.example'])('needs a login for the host name %s', bindAddress => {
  expect(() => new MultiProjectDashboardServer({ port: 5000, bindAddress })).toThrow('it has no login');
});
