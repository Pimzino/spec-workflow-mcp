import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import http from 'http';
import net from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { WebSocket } from 'ws';
import { SPEC_WORKFLOW_HOME_ENV } from '../../core/global-dir.js';
import { ProjectRegistry } from '../../core/project-registry.js';
import { MultiProjectDashboardServer } from '../multi-server.js';

interface Result { status: number; body: any }

const originalHome = process.env[SPEC_WORKFLOW_HOME_ENV];
let tempDir: string;
let project: string;
let outside: string;
let server: MultiProjectDashboardServer;
let port: number;
let base: string;

// fetch() does not allow setting Host, so use http directly
function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Result> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = http.request(
      { host: '127.0.0.1', port, method, path, headers: { ...(payload ? { 'content-type': 'application/json' } : {}), ...headers } },
      response => {
        let text = '';
        response.on('data', chunk => (text += chunk));
        response.on('end', () => {
          let parsed: unknown = text;
          try { parsed = JSON.parse(text); } catch { /* keep text */ }
          resolve({ status: response.statusCode ?? 0, body: parsed });
        });
      }
    );
    request.on('error', reject);
    request.end(payload);
  });
}

function openSocket(headers: Record<string, string>): Promise<number> {
  return new Promise(resolve => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    socket.on('open', () => { socket.close(); resolve(101); });
    socket.on('unexpected-response', (_request, response) => { response.resume(); resolve(response.statusCode ?? 0); });
    socket.on('error', () => {});
  });
}

async function writeApproval(id: string, filePath: string) {
  const dir = join(project, '.spec-workflow', 'approvals', 'demo');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(join(dir, `${id}.json`), JSON.stringify({
    id, filePath, title: id, type: 'document', status: 'pending', category: 'spec', categoryName: 'demo', createdAt: new Date().toISOString()
  }));
}

beforeAll(async () => {
  tempDir = await fs.mkdtemp(join(tmpdir(), 'specwf-security-'));
  project = join(tempDir, 'project');
  outside = join(tempDir, 'outside');
  await fs.mkdir(join(project, '.spec-workflow', 'specs', 'demo'), { recursive: true });
  await fs.mkdir(outside);
  await fs.writeFile(join(outside, 'requirements.md'), 'SECRET');
  await fs.writeFile(join(outside, 'tasks.md'), '- [ ] 1. Outside task\n');
  process.env[SPEC_WORKFLOW_HOME_ENV] = join(tempDir, 'home');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })));

  const projectId = await new ProjectRegistry().registerProject(project, process.pid);
  base = `/api/projects/${projectId}`;
  port = await new Promise<number>(resolve => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(free));
    });
  });
  server = new MultiProjectDashboardServer({ autoOpen: false, port, security: { rateLimitEnabled: false, auditLogEnabled: false } });
  await server.start();
});

afterAll(async () => {
  await server?.stop();
  vi.unstubAllGlobals();
  if (originalHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
  else process.env[SPEC_WORKFLOW_HOME_ENV] = originalHome;
  await fs.rm(tempDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await fs.writeFile(join(project, '.spec-workflow', 'specs', 'demo', 'requirements.md'), '# Demo');
  await fs.writeFile(join(project, '.spec-workflow', 'specs', 'demo', 'tasks.md'), '- [ ] 1. First\n');
});

describe('spec names', () => {
  const escape = encodeURIComponent('../../../outside');
  const routes: Array<[string, string, unknown?]> = [
    ['GET', ''], ['GET', '/all'], ['GET', '/all/archived'], ['PUT', '/tasks', { content: 'changed' }],
    ['POST', '/archive'], ['POST', '/unarchive'], ['GET', '/tasks/progress'],
    ['PUT', '/tasks/1/status', { status: 'completed' }],
    ['POST', '/implementation-log', { taskId: '1', artifacts: {} }],
    ['GET', '/implementation-log'], ['GET', '/implementation-log/task/1/stats']
  ];

  it.each(routes)('%s /specs/:name%s stays inside the project', async (method, suffix, body) => {
    const before = await fs.readdir(outside);
    expect(await send(method, `${base}/specs/${escape}${suffix}`, body)).toEqual({ status: 400, body: { error: 'Invalid name' } });
    expect(await fs.readdir(outside)).toEqual(before);
    expect(await fs.readFile(join(outside, 'tasks.md'), 'utf-8')).toBe('- [ ] 1. Outside task\n');
  });

  it('still accepts names with spaces and non-Latin letters', async () => {
    for (const name of ['My feature', '仕様-1', 'v1.2_final']) {
      const url = `${base}/specs/${encodeURIComponent(name)}`;
      await fs.mkdir(join(project, '.spec-workflow', 'specs', name), { recursive: true });
      expect((await send('PUT', `${url}/design`, { content: name })).status).toBe(200);
      expect((await send('GET', `${url}/all`)).body.design.content).toBe(name);
    }
  });
});

describe('symlinks out of the project', () => {
  it('are neither read nor written', async () => {
    const link = join(project, '.spec-workflow', 'specs', 'demo', 'requirements.md');
    await fs.rm(link);
    await fs.symlink(join(outside, 'requirements.md'), link);

    expect((await send('GET', `${base}/specs/demo/all`)).body.requirements).toBeNull();
    expect((await send('PUT', `${base}/specs/demo/requirements`, { content: 'changed' })).status).toBe(500);
    expect(await fs.readFile(join(outside, 'requirements.md'), 'utf-8')).toBe('SECRET');
    await fs.rm(link);
  });

  it('do not receive approval decisions', async () => {
    const target = join(outside, 'approval.json');
    const original = JSON.stringify({ id: 'linked', filePath: '.spec-workflow/specs/demo/requirements.md', status: 'pending', categoryName: 'demo' });
    await fs.writeFile(target, original);
    await fs.mkdir(join(project, '.spec-workflow', 'approvals', 'demo'), { recursive: true });
    await fs.symlink(target, join(project, '.spec-workflow', 'approvals', 'demo', 'linked.json'));

    expect((await send('POST', `${base}/approvals/linked/reject`)).status).toBe(500);
    expect(await fs.readFile(target, 'utf-8')).toBe(original);
  });
});

describe('approval content', () => {
  it('is not served for files outside the project', async () => {
    await writeApproval('absolute', join(outside, 'requirements.md'));
    await writeApproval('relative', '../outside/requirements.md');
    for (const id of ['absolute', 'relative']) {
      const result = await send('GET', `${base}/approvals/${id}/content`);
      expect(result.status).toBe(404);
      expect(JSON.stringify(result.body)).not.toContain('SECRET');
    }
  });

  it('still works for older approvals that hold an absolute or .spec-workflow path', async () => {
    await writeApproval('old-absolute', join(project, '.spec-workflow', 'specs', 'demo', 'requirements.md'));
    await writeApproval('old-relative', 'specs/demo/requirements.md');
    for (const id of ['old-absolute', 'old-relative']) {
      expect((await send('GET', `${base}/approvals/${id}/content`)).body.content).toBe('# Demo');
    }
  });

  it('rejects approval ids that are paths', async () => {
    expect((await send('GET', `${base}/approvals/${encodeURIComponent('../x')}/content`)).status).toBe(400);
  });
});

describe('snapshot metadata', () => {
  const snapshots = () => join(project, '.spec-workflow', 'approvals', 'demo', '.snapshots', 'requirements.md');
  const writeMetadata = async (metadata: object) => {
    await fs.rm(snapshots(), { recursive: true, force: true });
    await fs.mkdir(snapshots(), { recursive: true });
    await fs.writeFile(join(snapshots(), 'metadata.json'), JSON.stringify(metadata));
  };

  it('cannot point at files outside the project', async () => {
    await fs.writeFile(join(outside, 'creds.json'), '{"token":"SECRET","version":1}');
    await writeApproval('snap-read', '.spec-workflow/specs/demo/requirements.md');
    await writeMetadata({ currentVersion: 1, snapshots: [{ version: 1, filename: '../../../../../../outside/creds.json' }] });
    expect((await send('GET', `${base}/approvals/snap-read/snapshots`)).body).toEqual([]);
  });

  it('cannot choose where a new snapshot is written', async () => {
    const before = await fs.readdir(outside);
    await writeApproval('snap-write', '.spec-workflow/specs/demo/requirements.md');
    await writeMetadata({ currentVersion: '/../../../../../../../outside/pwn', snapshots: [] });
    expect((await send('POST', `${base}/approvals/snap-write/approve`)).status).toBe(200);
    expect(await fs.readdir(outside)).toEqual(before);
    expect((await send('GET', `${base}/approvals/snap-write/snapshots`)).body).toHaveLength(1);
  });
});

describe('requests from other sites', () => {
  it('are rejected by Host', async () => {
    expect((await send('GET', '/api/projects/list', undefined, { host: `evil.example:${port}` })).status).toBe(403);
    expect((await send('GET', '/api/projects/list', undefined, { host: `localhost:${port}` })).status).toBe(200);
  });

  it('are rejected by Origin', async () => {
    await writeApproval('pending', '.spec-workflow/specs/demo/requirements.md');
    const url = `${base}/approvals/pending/approve`;
    expect((await send('POST', url, undefined, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await send('POST', url, undefined, { origin: `http://localhost:${port}` })).status).toBe(200);
  });

  it('cannot open a WebSocket', async () => {
    expect(await openSocket({ origin: 'https://evil.example' })).toBe(403);
    expect(await openSocket({ origin: `http://evil.example:${port}`, host: `evil.example:${port}` })).toBe(403);
    expect(await openSocket({ origin: `http://localhost:${port}` })).toBe(101);
  });
});

describe('cleanup jobs', () => {
  const job = { id: 'job-1', name: 'Clean', type: 'cleanup-specs', enabled: false, config: { daysOld: 30 }, schedule: '0 2 * * *' };

  it.each([
    { config: { daysOld: -1 } }, { config: { daysOld: 0 } }, { config: { daysOld: '30' } }, { config: {} },
    { type: 'other' }, { schedule: 'banana' }, { id: '../x' }
  ])('reject %j', async change => {
    expect((await send('POST', '/api/jobs', { ...job, ...change })).status).toBe(400);
  });

  it('accept valid jobs and reject bad updates', async () => {
    expect((await send('POST', '/api/jobs', job)).status).toBe(200);
    expect((await send('PUT', '/api/jobs/job-1', { config: { daysOld: -5 } })).status).toBe(400);
    expect((await send('PUT', '/api/jobs/job-1', { name: 'Renamed' })).status).toBe(200);
    expect((await send('GET', '/api/jobs/job-1')).body).toMatchObject({ name: 'Renamed', config: { daysOld: 30 } });
  });
});

it('lets a job with bad saved values be switched off', async () => {
  const settingsPath = join(tempDir, 'home', 'settings.json');
  const settings = JSON.parse(await fs.readFile(settingsPath, 'utf-8'));
  settings.automationJobs.push({ id: 'old', name: 'Old', type: 'cleanup-specs', enabled: true, config: { daysOld: -1 }, schedule: '0 2 * * *', createdAt: '' });
  await fs.writeFile(settingsPath, JSON.stringify(settings));
  expect((await send('PUT', '/api/jobs/old', { name: 'New' })).status).toBe(400);
  expect((await send('PUT', '/api/jobs/old', { enabled: false })).status).toBe(200);
});

it('treats the changelog version as plain text', async () => {
  expect((await send('GET', `/api/changelog/${encodeURIComponent('.*')}`)).status).toBe(404);
});
