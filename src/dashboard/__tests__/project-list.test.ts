import { spawn, type ChildProcess } from 'child_process';
import { promises as fs } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectRegistry } from '../../core/project-registry.js';
import { MultiProjectDashboardServer } from '../multi-server.js';
import { freePort } from '../../__tests__/free-port.js';
import { DashboardHarness } from './dashboard-harness.js';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let dashboard: DashboardHarness;
const agents: ChildProcess[] = [];

const list = async () => (await dashboard.send('GET', '/api/projects/list')).body as { projectId: string; projectName: string; available: boolean; instances: unknown[] }[];
const entry = async (projectId = dashboard.projectId) => (await list()).find(project => project.projectId === projectId);

/** Another process that registers a project like an MCP server does, and unregisters it when its input ends. */
async function startAgent(projectPath: string): Promise<ChildProcess> {
  const script = join(dashboard.root, 'agent.mts');
  await fs.writeFile(script, `
    import { ProjectRegistry } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../../core/project-registry.ts')).href)};
    const registry = new ProjectRegistry();
    await registry.registerProject(process.argv[2], process.pid);
    console.log('registered');
    for await (const _ of process.stdin);
    await registry.unregisterProject(process.argv[2], process.pid);
  `);
  const agent = spawn(process.execPath, ['--import', 'tsx', script, projectPath], { stdio: ['pipe', 'pipe', 'inherit'] });
  agents.push(agent);
  await new Promise(resolve => agent.stdout!.once('data', resolve));
  return agent;
}

const closed = (agent: ChildProcess) => new Promise(resolve => agent.once('exit', resolve));

async function restartDashboard() {
  await dashboard.server.stop();
  dashboard.port = await freePort();
  dashboard.server = new MultiProjectDashboardServer({ autoOpen: false, port: dashboard.port, security: { rateLimitEnabled: false, auditLogEnabled: false } });
  await dashboard.server.start();
}

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
});

afterEach(async () => {
  for (const agent of agents.splice(0)) agent.kill('SIGKILL');
  await dashboard.stop();
  vi.restoreAllMocks();
});

describe('a project without an agent', () => {
  it('stays, its approvals can be answered, also after a restart of the dashboard', async () => {
    const path = join(dashboard.root, 'second');
    await fs.mkdir(path);
    const { next } = await dashboard.connect('');
    const [first, second] = [await startAgent(path), await startAgent(path)];
    const isSecond = (project: { projectName: string }) => project.projectName === 'second';
    const connected = await next('projects-update', message => message.data.projects.find(isSecond)?.instances.length === 2);
    const { projectId, available } = connected.data.projects.find(isSecond);
    expect(available).toBe(true);

    first.stdin!.end();
    await closed(first);
    await next('projects-update', message => message.data.projects.find(isSecond)?.instances.length === 1);
    // Killed, so it cannot say goodbye
    second.kill('SIGKILL');
    await next('projects-update', message => message.data.projects.find(isSecond)?.instances.length === 0);

    await restartDashboard();
    expect(await entry(projectId)).toEqual({ projectId, projectName: 'second', projectPath: path, available: true, instances: [] });

    await fs.mkdir(join(path, '.spec-workflow', 'approvals', 'demo'), { recursive: true });
    const approval = join(path, '.spec-workflow', 'approvals', 'demo', 'a.json');
    await fs.writeFile(approval, JSON.stringify({ id: 'a', title: 'a', filePath: 'x.md', type: 'document', status: 'pending', category: 'spec', categoryName: 'demo', createdAt: new Date().toISOString() }));
    expect((await dashboard.send('POST', `/api/projects/${projectId}/approvals/a/approve`, {})).status).toBe(200);
    expect(JSON.parse(await fs.readFile(approval, 'utf-8')).status).toBe('approved');
  });

  it('leaves the list only when the user removes it, keeps its files, and returns with an agent', async () => {
    await dashboard.write('specs/demo/design.md', '# Design');
    expect((await dashboard.send('DELETE', dashboard.base)).status).toBe(200);
    await restartDashboard();
    expect(await list()).toEqual([]);
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/design.md'), 'utf-8')).toBe('# Design');

    await startAgent(dashboard.project);
    await vi.waitFor(async () => expect(await entry()).toMatchObject({ available: true, instances: [{ pid: agents[0].pid }] }), { timeout: 10_000 });
    expect((await dashboard.send('GET', `${dashboard.base}/specs`)).body).toHaveLength(1);
  });

  it('has no agent when it is added by hand, and nothing is written to its folder', async () => {
    const path = join(dashboard.root, 'by-hand');
    await fs.mkdir(path);
    const { body } = await dashboard.send('POST', '/api/projects/add', { projectPath: path });
    expect(await entry(body.projectId)).toMatchObject({ available: true, instances: [] });
    await restartDashboard();
    expect(await entry(body.projectId)).toMatchObject({ available: true, instances: [] });
    expect(await fs.readdir(path)).toEqual([]);
  });
});

describe('a project whose folder is missing', () => {
  it('stays without creating anything, does not disturb others, and recovers', async () => {
    await dashboard.write('specs/demo/design.md', '# Design');
    const other = join(dashboard.root, 'other');
    await fs.mkdir(join(other, '.spec-workflow', 'specs', 'fine'), { recursive: true });
    const otherId = await new ProjectRegistry().addProject(other);
    const { next } = await dashboard.connect();
    await next('initial');

    const aside = join(dashboard.root, 'unplugged');
    // Windows does not let anybody move a folder that is being watched
    if (process.platform === 'win32') await dashboard.server.stop();
    await fs.rename(dashboard.project, aside);
    if (process.platform !== 'win32') {
      await next('projects-update', message => message.data.projects.some((project: { available: boolean }) => !project.available));
    }
    await restartDashboard();
    expect(await entry()).toMatchObject({ available: false });

    expect((await dashboard.send('GET', `${dashboard.base}/info`)).status).toBe(200);
    expect((await dashboard.send('GET', `${dashboard.base}/specs`)).body).toEqual([]);
    expect(await dashboard.send('PUT', `${dashboard.base}/specs/demo/design`, { content: 'x' }))
      .toMatchObject({ status: 409, body: { error: expect.stringContaining('was not found') } });
    expect((await dashboard.send('GET', `/api/projects/${otherId}/specs`)).body).toMatchObject([{ name: 'fine' }]);
    for (const type of ['cleanup-specs', 'cleanup-archived-specs', 'cleanup-approvals']) {
      await dashboard.send('POST', '/api/jobs', { id: type, name: type, type, enabled: false, config: { daysOld: 1 }, schedule: '0 2 * * *' });
      expect((await dashboard.send('POST', `/api/jobs/${type}/run`)).body).toMatchObject({ success: true, itemsDeleted: 0 });
    }
    expect(await fs.readdir(dashboard.root)).not.toContain('project');

    const { next: nextAfter } = await dashboard.connect();
    await fs.rename(aside, dashboard.project);
    expect((await nextAfter('initial', message => message.data.specs.length === 1)).data.specs).toMatchObject([{ name: 'demo' }]);
    await vi.waitFor(async () => expect(await entry()).toMatchObject({ available: true }));
    await dashboard.write('specs/new/design.md', '# New');
    await nextAfter('spec-update', message => message.data.specs.length === 2);
  });

  it('can still be removed from the list', async () => {
    await dashboard.server.stop();
    await fs.rm(dashboard.project, { recursive: true });
    await restartDashboard();
    expect(await entry()).toMatchObject({ available: false });
    expect((await dashboard.send('DELETE', dashboard.base)).status).toBe(200);
    expect(await list()).toEqual([]);
  });
});

it('cleanup jobs reach projects without an agent, with the same protection', async () => {
  await dashboard.write('specs/old/design.md', '# Old');
  await dashboard.write('specs/waiting/design.md', '# Waiting');
  await dashboard.writeApproval('a', { categoryName: 'other', filePath: '.spec-workflow/specs/waiting/design.md' });
  await new ProjectRegistry().unregisterProject(dashboard.project, process.pid);
  await vi.waitFor(async () => expect(await entry()).toMatchObject({ instances: [] }), { timeout: 10_000 });
  vi.useFakeTimers({ now: Date.now() + 40 * 24 * 60 * 60 * 1000, toFake: ['Date'] });
  try {
    await dashboard.send('POST', '/api/jobs', { id: 'c', name: 'c', type: 'cleanup-specs', enabled: false, config: { daysOld: 30 }, schedule: '0 2 * * *' });
    expect((await dashboard.send('POST', '/api/jobs/c/run')).body).toMatchObject({ success: true, itemsArchived: 1, itemsDeleted: 0 });
  } finally {
    vi.useRealTimers();
  }
  expect(await fs.readdir(dashboard.workflowPath('specs'))).toEqual(['waiting']);
});
