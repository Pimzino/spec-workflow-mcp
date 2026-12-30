import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { join } from 'path';
import { DashboardHarness } from './dashboard-harness.js';

let dashboard: DashboardHarness;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
  await dashboard.write('specs/demo/requirements.md', '# Demo\n');
  await dashboard.writeApproval('one');
  // The watcher reports files that appear right after the start. Wait until that is over.
  await new Promise(resolve => setTimeout(resolve, 1500));
});

afterEach(async () => {
  await dashboard.stop();
  vi.restoreAllMocks();
});

describe('WebSocket', () => {
  it('sends the projects and the state of the requested project', async () => {
    const { messages } = await dashboard.connect();
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(messages.find(message => message.type === 'projects-update')?.data.projects).toMatchObject([{ projectId: dashboard.projectId }]);
    expect(messages.find(message => message.type === 'initial')).toMatchObject({
      projectId: dashboard.projectId, data: { specs: [{ name: 'demo' }], approvals: [{ id: 'one' }] }
    });
  });

  it('sends the state after a subscribe message and ignores nonsense', async () => {
    const { socket, next } = await dashboard.connect('');
    await next('projects-update');
    for (const nonsense of ['no json', 'null', '{}', '{"type":"subscribe"}']) socket.send(nonsense);
    socket.send(JSON.stringify({ type: 'subscribe', projectId: dashboard.projectId }));
    expect((await next('initial')).data.specs).toMatchObject([{ name: 'demo' }]);
  });

  it('reports changes on disk', async () => {
    const { next } = await dashboard.connect();
    await next('initial');

    await dashboard.write('specs/new-one/requirements.md', '# New');
    const created = await next('spec-update', message => message.data.specs.length === 2);
    expect(created).toMatchObject({ projectId: dashboard.projectId, data: { archivedSpecs: [] } });

    await dashboard.write('specs/demo/tasks.md', '- [-] 1. First\n');
    expect(await next('task-status-update')).toMatchObject({
      projectId: dashboard.projectId,
      data: { specName: 'demo', taskList: [{ id: '1' }], summary: { total: 1, inProgress: 1 }, inProgress: '1' }
    });

    await dashboard.write('steering/tech.md', '# Tech');
    expect((await next('steering-update')).data).toMatchObject({ exists: true, documents: { tech: true } });

    await dashboard.writeApproval('two', { categoryName: 'new-one' });
    expect((await next('approval-update', message => message.data.length === 2)).projectId).toBe(dashboard.projectId);

    await fs.rm(dashboard.workflowPath('approvals/demo/one.json'));
    await next('approval-update', message => message.data.length === 1);

    await fs.rm(dashboard.workflowPath('specs/new-one'), { recursive: true });
    await next('spec-update', message => message.data.specs.length === 1);
  }, 30000);

  it('reports actions taken in another tab', async () => {
    const { next } = await dashboard.connect();
    await next('initial');
    await dashboard.send('POST', `${dashboard.base}/approvals/batch/approve`, { ids: ['one'] });
    expect(await next('batch-approval-update')).toMatchObject({ action: 'approve', ids: ['one'], count: 1 });
    await dashboard.send('POST', `${dashboard.base}/approvals/batch/undo`, { ids: ['one'] });
    expect(await next('batch-approval-undo')).toMatchObject({ ids: ['one'], count: 1 });

    await dashboard.send('POST', `${dashboard.base}/specs/demo/implementation-log`, {
      taskId: '1', summary: 's', timestamp: new Date().toISOString(), filesModified: [], filesCreated: [],
      statistics: { linesAdded: 1, linesRemoved: 0, filesChanged: 0 }, artifacts: {}
    });
    expect(await next('implementation-log-update')).toMatchObject({ projectId: dashboard.projectId, data: { specName: 'demo', entries: [{ taskId: '1' }] } });

    await dashboard.send('POST', `${dashboard.base}/specs/demo/archive`, {});
    expect((await next('spec-update', message => message.data.archivedSpecs.length === 1)).data.specs).toEqual([]);
  }, 20000);

  it('reports new projects to everybody', async () => {
    const { next } = await dashboard.connect('');
    await next('projects-update');
    const second = join(dashboard.root, 'second');
    await fs.mkdir(second);
    await dashboard.send('POST', '/api/projects/add', { projectPath: second });
    await next('projects-update', message => message.data.projects.length === 2);
  });
});
