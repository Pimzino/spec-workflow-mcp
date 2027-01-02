import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { join } from 'path';
import { DashboardHarness } from './dashboard-harness.js';

const TASKS = '# Tasks\n\n- [x] 1. First\n  - Purpose: start\n- [-] 2. Second\n- [ ] 3. Third\n';
const ISO = expect.stringMatching(/^\d{4}-\d\d-\d\dT/);
let dashboard: DashboardHarness;
let base: string;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
  base = dashboard.base;
  await dashboard.write('specs/demo/requirements.md', '# Demo\n');
  await dashboard.write('specs/demo/tasks.md', TASKS);
});

afterEach(async () => {
  await dashboard.stop();
  vi.restoreAllMocks();
});

const get = (path: string) => dashboard.send('GET', path);
const post = (path: string, body?: unknown) => dashboard.send('POST', path, body);
const put = (path: string, body?: unknown) => dashboard.send('PUT', path, body);

describe('general', () => {
  it('answers the health check', async () => {
    expect(await get('/api/test')).toMatchObject({ status: 200, body: { message: 'MCP Workflow Dashboard Online!' } });
  });

  it('sends security headers', async () => {
    const { headers } = await get('/api/test');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(headers.get('content-security-policy')).toContain("default-src 'self'");
  });

  it('serves the favicon', async () => {
    const reply = await get('/favicon.ico');
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('image/svg+xml');
  });

  it.each([
    ['GET', '/info'], ['GET', '/specs'], ['GET', '/specs/archived'], ['GET', '/specs/demo'], ['GET', '/specs/demo/all'],
    ['GET', '/specs/demo/all/archived'], ['PUT', '/specs/demo/design'], ['POST', '/specs/demo/archive'], ['POST', '/specs/demo/unarchive'],
    ['GET', '/specs/demo/tasks/progress'], ['PUT', '/specs/demo/tasks/1/status'], ['POST', '/specs/demo/implementation-log'],
    ['GET', '/specs/demo/implementation-log'], ['GET', '/specs/demo/implementation-log/task/1/stats'],
    ['GET', '/approvals'], ['GET', '/approvals/a/content'], ['GET', '/approvals/a/snapshots'], ['GET', '/approvals/a/snapshots/1'],
    ['GET', '/approvals/a/diff?from=1'], ['POST', '/approvals/a/snapshot'], ['POST', '/approvals/a/approve'],
    ['POST', '/approvals/batch/approve'], ['POST', '/approvals/batch/undo'], ['GET', '/steering/tech'], ['PUT', '/steering/tech']
  ])('%s %s of an unknown project is a 404', async (method, path) => {
    const body = method === 'GET' ? undefined : {};
    expect(await dashboard.send(method, `/api/projects/nope${path}`, body)).toMatchObject({ status: 404, body: { error: 'Project not found' } });
  });
});

describe('projects', () => {
  it('lists, adds and removes', async () => {
    expect((await get('/api/projects/list')).body).toEqual([
      { projectId: dashboard.projectId, projectName: 'project', projectPath: dashboard.project, available: true, instances: [{ pid: process.pid, registeredAt: ISO }] }
    ]);
    const second = join(dashboard.root, 'second');
    await fs.mkdir(second);
    const added = await post('/api/projects/add', { projectPath: second });
    expect(added).toMatchObject({ status: 200, body: { success: true, projectId: expect.any(String) } });
    expect((await post('/api/projects/add', { projectPath: second })).body.projectId).toBe(added.body.projectId);
    expect((await get('/api/projects/list')).body).toHaveLength(2);

    expect(await dashboard.send('DELETE', `/api/projects/${added.body.projectId}`)).toMatchObject({ status: 200, body: { success: true } });
    expect((await get('/api/projects/list')).body).toHaveLength(1);
  });

  it('needs a path to add', async () => {
    expect((await post('/api/projects/add', {})).status).toBe(400);
  });

  it('describes a project', async () => {
    await dashboard.write('steering/tech.md', '# Tech');
    expect((await get(`${base}/info`)).body).toMatchObject({
      projectId: dashboard.projectId, projectName: 'project', projectPath: dashboard.project,
      steering: { exists: true, documents: { product: false, tech: true, structure: false }, lastModified: ISO }
    });
  });
});

describe('specs', () => {
  const summary = {
    name: 'demo', displayName: 'Demo', createdAt: ISO, lastModified: ISO,
    phases: { requirements: { exists: true, lastModified: ISO }, design: { exists: false }, tasks: { exists: true, lastModified: ISO }, implementation: { exists: true } },
    taskProgress: { total: 3, completed: 1, pending: 1, inProgress: 1, blocked: 0 }
  };

  it('lists and describes', async () => {
    expect((await get(`${base}/specs`)).body).toMatchObject([summary]);
    expect((await get(`${base}/specs/demo`)).body).toMatchObject(summary);
    expect(await get(`${base}/specs/none`)).toMatchObject({ status: 404, body: { error: 'Spec not found' } });
    expect((await get(`${base}/specs/archived`)).body).toEqual([]);
  });

  it('names specs as a sentence, active and archived', async () => {
    await dashboard.write('specs/order-tracking_events/design.md', '# x');
    await dashboard.write('archive/specs/2-ünits--API/design.md', '# x');
    await dashboard.write('archive/specs/__/design.md', '# x');
    expect((await get(`${base}/specs`)).body).toMatchObject([{ displayName: 'Demo' }, { name: 'order-tracking_events', displayName: 'Order tracking events' }]);
    expect((await get(`${base}/specs/archived`)).body.map((spec: { displayName: string }) => spec.displayName).sort()).toEqual(['2 ünits API', '__']);
  });

  it('reads and saves documents', async () => {
    expect((await get(`${base}/specs/demo/all`)).body).toEqual({
      requirements: { content: '# Demo\n', lastModified: ISO, version: expect.any(String) }, design: null, tasks: { content: TASKS, lastModified: ISO, version: expect.any(String) }
    });
    expect(await put(`${base}/specs/demo/design`, { content: '# Design' })).toMatchObject({ status: 200, body: { success: true, message: 'Document saved successfully' } });
    expect((await get(`${base}/specs/demo/all`)).body.design.content).toBe('# Design');
    expect((await put(`${base}/specs/demo/design`, { content: '' })).status).toBe(200);
    expect((await put(`${base}/specs/demo/design`, { content: 5 })).status).toBe(400);
    expect((await put(`${base}/specs/demo/design`, {})).status).toBe(400);
    expect((await put(`${base}/specs/demo/other`, { content: 'x' })).status).toBe(400);
  });

  it('archives and restores', async () => {
    expect(await post(`${base}/specs/demo/archive`, {})).toMatchObject({ status: 200, body: { success: true, message: "Spec 'demo' archived successfully" } });
    expect((await get(`${base}/specs`)).body).toEqual([]);
    expect((await get(`${base}/specs/archived`)).body).toMatchObject([summary]);
    expect((await get(`${base}/specs/demo/all/archived`)).body.requirements.content).toBe('# Demo\n');
    expect(await post(`${base}/specs/demo/archive`, {})).toMatchObject({ status: 400, body: { error: "Spec 'demo' not found in active specs" } });
    expect(await post(`${base}/specs/demo/unarchive`)).toMatchObject({ status: 200, body: { success: true, message: "Spec 'demo' unarchived successfully" } });
    expect(await post(`${base}/specs/demo/unarchive`)).toMatchObject({ status: 400, body: { error: "Spec 'demo' not found in archive" } });
  });
});

describe('tasks', () => {
  it('reports progress', async () => {
    expect((await get(`${base}/specs/demo/tasks/progress`)).body).toMatchObject({
      total: 3, completed: 1, inProgress: '2', progress: expect.closeTo(33.33, 1), lastModified: ISO,
      taskList: [{ id: '1', status: 'completed' }, { id: '2', status: 'in-progress' }, { id: '3', status: 'pending' }]
    });
    expect((await get(`${base}/specs/none/tasks/progress`)).status).toBe(404);
  });

  it('changes a status', async () => {
    expect(await put(`${base}/specs/demo/tasks/3/status`, { status: 'blocked', reason: 'keys' })).toMatchObject({
      status: 200, body: { success: true, message: 'Task 3 status updated to blocked', task: { id: '3', status: 'blocked' } }
    });
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/tasks.md'), 'utf-8')).toContain('- [~] 3. Third\n  - _Blocked: keys_');
    expect((await put(`${base}/specs/demo/tasks/1/status`, { status: 'completed' })).body.message).toBe('Task 1 already has status completed');
  });

  it('refuses unknown tasks, files and values', async () => {
    expect(await put(`${base}/specs/demo/tasks/9/status`, { status: 'completed' })).toMatchObject({ status: 404, body: { error: 'Task 9 not found' } });
    expect(await put(`${base}/specs/none/tasks/1/status`, { status: 'completed' })).toMatchObject({ status: 404, body: { error: 'Tasks file not found' } });
    expect((await put(`${base}/specs/demo/tasks/1/status`, { status: 'done' })).status).toBe(400);
    expect((await put(`${base}/specs/demo/tasks/1/status`, {})).status).toBe(400);
  });
});

describe('implementation logs', () => {
  const entry = (taskId: string, summary: string) => ({
    taskId, summary, timestamp: '2026-01-02T03:04:05.000Z', filesModified: ['a.ts'], filesCreated: [],
    statistics: { linesAdded: 5, linesRemoved: 2, filesChanged: 1 },
    artifacts: { functions: [{ name: 'run', purpose: 'runs', location: 'a.ts:1', isExported: true }] }
  });

  it('adds, lists, searches and counts', async () => {
    const added = await post(`${base}/specs/demo/implementation-log`, entry('1', 'Added login'));
    expect(added).toMatchObject({ status: 200, body: { ...entry('1', 'Added login'), id: expect.any(String) } });
    await post(`${base}/specs/demo/implementation-log`, entry('2', 'Added logout'));

    expect((await get(`${base}/specs/demo/implementation-log`)).body.entries).toHaveLength(2);
    expect((await get(`${base}/specs/demo/implementation-log?taskId=2`)).body.entries).toMatchObject([entry('2', 'Added logout')]);
    expect((await get(`${base}/specs/demo/implementation-log?search=login`)).body.entries).toMatchObject([entry('1', 'Added login')]);
    expect((await get(`${base}/specs/demo/implementation-log/task/1/stats`)).body).toMatchObject({
      totalImplementations: 1, totalFilesModified: 1, totalFilesCreated: 0, totalLinesAdded: 5, totalLinesRemoved: 2, lastImplementation: { taskId: '1' }
    });
  });

  it('needs artifacts', async () => {
    expect((await post(`${base}/specs/demo/implementation-log`, { taskId: '1' })).status).toBe(400);
  });
});

describe('approvals', () => {
  beforeEach(() => dashboard.writeApproval('one'));

  it('lists only pending ones and shows their content', async () => {
    await dashboard.writeApproval('done', { status: 'approved' });
    expect((await get(`${base}/approvals`)).body).toMatchObject([{ id: 'one', status: 'pending' }]);
    expect((await get(`${base}/approvals/one/content`)).body).toEqual({
      content: '# Demo\n', filePath: dashboard.workflowPath('specs/demo/requirements.md'), version: expect.any(String)
    });
    expect(await get(`${base}/approvals/none/content`)).toMatchObject({ status: 404, body: { error: 'Approval not found or no file path' } });
  });

  const stored = async (id: string) => JSON.parse(await fs.readFile(dashboard.workflowPath('approvals/demo', `${id}.json`), 'utf-8'));

  it('records decisions', async () => {
    const comments = [{ type: 'selection', selectedText: 'Demo', comment: 'Rename', timestamp: '2026-01-01T00:00:00.000Z', lineNumber: 1, highlightColor: '#fff' }];
    expect(await post(`${base}/approvals/one/needs-revision`, { response: 'Please fix', annotations: 'note', comments })).toMatchObject({ status: 200, body: { success: true } });
    expect(await stored('one')).toMatchObject({ status: 'needs-revision', response: 'Please fix', annotations: 'note', comments, respondedAt: ISO });
    expect((await post(`${base}/approvals/one/approve`)).status).toBe(422);
    expect((await stored('one')).status).toBe('needs-revision');
    await dashboard.writeApproval('two');
    expect((await post(`${base}/approvals/two/reject`, { response: 'no' })).status).toBe(200);
    expect((await post(`${base}/approvals/one/explode`, {})).status).toBe(400);
  });

  it('decides and undoes in batches', async () => {
    await dashboard.writeApproval('two');
    const { body } = await post(`${base}/approvals/batch/approve`, { ids: ['one', 'two', 'none'], response: 'ok' });
    expect(body).toEqual({
      success: false, total: 3, succeeded: ['one', 'two'], failed: [{ id: 'none', error: 'Approval none not found', reason: 'gone' }], decisions: { one: ISO, two: ISO }
    });
    expect((await stored('two'))).toMatchObject({ status: 'approved', response: 'ok' });
    expect((await post(`${base}/approvals/batch/undo`, { decisions: { one: body.decisions.one } })).body).toEqual({ success: true, total: 1, succeeded: ['one'], failed: [] });
    expect(await stored('one')).not.toHaveProperty('response');
    expect((await stored('one')).status).toBe('pending');
  });

  it.each(['approve', 'undo'])('checks the ids of batch/%s', async action => {
    for (const ids of [undefined, 'one', [], ['../x'], Array.from({ length: 101 }, (_, index) => `a${index}`)]) {
      const body = action === 'undo' ? { decisions: Array.isArray(ids) ? Object.fromEntries(ids.map(id => [id, ''])) : ids } : { ids };
      expect((await post(`${base}/approvals/batch/${action}`, body)).status, JSON.stringify(ids)).toBe(400);
    }
    expect((await post(`${base}/approvals/batch/needs-revision`, { ids: ['one'] })).status).toBe(400);
  });

  it('keeps snapshots and compares them', async () => {
    expect(await post(`${base}/approvals/one/snapshot`, {})).toMatchObject({ status: 200, body: { success: true, message: 'Snapshot captured successfully' } });
    await dashboard.write('specs/demo/requirements.md', '# Demo\nMore\n');
    expect((await get(`${base}/approvals/one/snapshots`)).body).toMatchObject([{ version: 1, trigger: 'manual', content: '# Demo\n', approvalId: 'one' }]);
    expect((await get(`${base}/approvals/one/snapshots/1`)).body).toMatchObject({ version: 1 });
    expect(await get(`${base}/approvals/one/snapshots/7`)).toMatchObject({ status: 404, body: { error: 'Snapshot version 7 not found' } });
    expect((await get(`${base}/approvals/one/snapshots/x`)).status).toBe(400);
    expect((await get(`${base}/approvals/one/diff?from=1`)).body).toMatchObject({ additions: 1, deletions: 0, changes: 0, chunks: [{ lines: [{ type: 'normal' }, { type: 'add', content: 'More' }] }] });
    expect((await get(`${base}/approvals/one/diff?from=0&to=1`)).body.additions).toBe(1);
    expect((await get(`${base}/approvals/one/diff?from=1&to=current`)).status).toBe(200);
    for (const query of ['', '?from=x', '?from=1&to=x']) expect((await get(`${base}/approvals/one/diff${query}`)).status).toBe(400);
  });
});

describe('steering', () => {
  it('reads and saves', async () => {
    expect((await get(`${base}/steering/tech`)).body).toEqual({ content: '', lastModified: ISO, version: '' });
    expect(await put(`${base}/steering/tech`, { content: '# Tech' })).toMatchObject({ status: 200, body: { success: true, message: 'Steering document saved successfully' } });
    expect((await get(`${base}/steering/tech`)).body).toEqual({ content: '# Tech', lastModified: ISO, version: expect.any(String) });
    expect((await get(`${base}/steering/other`)).status).toBe(400);
    expect((await put(`${base}/steering/other`, { content: '' })).status).toBe(400);
    expect((await put(`${base}/steering/tech`, {})).status).toBe(400);
  });
});

describe('jobs', () => {
  const job = { id: 'job-1', name: 'Clean', type: 'cleanup-approvals', enabled: false, config: { daysOld: 30 }, schedule: '0 2 * * *' };

  it('creates, changes, runs and deletes', async () => {
    expect((await get('/api/jobs')).body).toEqual([]);
    expect(await post('/api/jobs', job)).toMatchObject({ status: 200, body: { success: true, message: 'Job created successfully' } });
    expect((await get('/api/jobs')).body).toEqual([{ ...job, createdAt: ISO }]);
    expect(await post('/api/jobs', job)).toMatchObject({ status: 400, body: { error: 'Job with ID job-1 already exists' } });
    expect(await put('/api/jobs/job-1', { ...job, name: 'New', enabled: true })).toMatchObject({ status: 200, body: { success: true, message: 'Job updated successfully' } });
    expect((await get('/api/jobs/job-1')).body).toMatchObject({ name: 'New', enabled: true });
    expect((await post('/api/jobs/job-1/run')).body).toMatchObject({ jobId: 'job-1', jobName: 'New', success: true, itemsProcessed: 0, itemsDeleted: 0, startTime: ISO, endTime: ISO });
    expect((await get('/api/jobs/job-1/history?limit=5')).status).toBe(200);
    expect((await get('/api/jobs/job-1/stats')).body).toMatchObject({ failedExecutions: 0, totalItemsDeleted: 0 });
    expect(await dashboard.send('DELETE', '/api/jobs/job-1')).toMatchObject({ status: 200, body: { success: true, message: 'Job deleted successfully' } });
  });

  it('refuses unknown and incomplete jobs', async () => {
    expect(await get('/api/jobs/none')).toMatchObject({ status: 404, body: { error: 'Job not found' } });
    expect((await put('/api/jobs/none', { name: 'x' })).status).toBe(400);
    expect((await post('/api/jobs/none/run')).status).toBe(400);
    expect((await dashboard.send('DELETE', '/api/jobs/none')).status).toBe(400);
    expect((await post('/api/jobs', { id: 'x' })).status).toBe(400);
  });
});

describe('changelog', () => {
  it.each(['/api', () => base])('returns one version from %s', async prefix => {
    const path = typeof prefix === 'string' ? prefix : prefix();
    const reply = await get(`${path}/changelog/2.2.7`);
    expect(reply.status).toBe(200);
    expect(reply.body.content).toMatch(/^## \[2\.2\.7\]/);
    expect(reply.body.content.match(/^## \[/gm)).toHaveLength(1);
    expect(await get(`${path}/changelog/0.0.0`)).toMatchObject({ status: 404, body: { error: 'Changelog for version 0.0.0 not found' } });
  });
});

describe('saving over a file that changed on disk', () => {
  it.each([['specs/demo/requirements', 'specs/demo/requirements.md'], ['steering/tech', 'steering/tech.md']])('%s', async (route, file) => {
    await dashboard.write(file, 'first');
    const path = `${base}/${route}`;
    const opened = route.startsWith('steering')
      ? (await get(path)).body.lastModified
      : (await get(`${base}/specs/demo/all`)).body.requirements.lastModified;

    const saved = await put(path, { content: 'mine', lastModified: opened });
    expect(saved).toMatchObject({ status: 200, body: { success: true, lastModified: ISO } });

    await dashboard.write(file, 'from the agent');
    await fs.utimes(dashboard.workflowPath(file), new Date(), new Date(Date.now() + 5000));
    const refused = await put(path, { content: 'mine again', lastModified: saved.body.lastModified });
    expect(refused).toMatchObject({ status: 409, body: { error: expect.stringContaining('changed on disk') } });
    expect(await fs.readFile(dashboard.workflowPath(file), 'utf-8')).toBe('from the agent');

    // Without a version the save still goes through, as before
    expect((await put(path, { content: 'forced' })).status).toBe(200);
  });
});

describe('overview data', () => {
  it('merges documents, reviews and logs into one activity list, newest first', async () => {
    await dashboard.writeApproval('approval_1', { status: 'approved', category: 'spec', categoryName: 'demo', createdAt: '2020-01-01T00:00:00.000Z', respondedAt: '2020-01-02T00:00:00.000Z' });
    await post(`${base}/specs/demo/implementation-log`, {
      taskId: '1', summary: 'Built it', timestamp: '2020-01-03T00:00:00.000Z', filesModified: ['a.ts'], filesCreated: ['b.ts'],
      statistics: { linesAdded: 5, linesRemoved: 2, filesChanged: 2 }, artifacts: {}
    });
    const { status, body } = await get(`${base}/activity`);
    expect(status).toBe(200);
    expect(body.total).toBe(5);
    expect(body.events.slice(-3)).toEqual([
      expect.objectContaining({ type: 'task-logged', specName: 'demo', taskId: '1', summary: 'Built it', linesAdded: 5, linesRemoved: 2, files: 2 }),
      expect.objectContaining({ type: 'review-decided', status: 'approved', specName: 'demo' }),
      expect.objectContaining({ type: 'review-requested', pending: false })
    ]);
    expect((await get(`${base}/activity?limit=1`)).body.events).toHaveLength(1);
    expect((await get(`${base}/activity?limit=x`)).status).toBe(400);
  });

  it('lists the tasks of all specs', async () => {
    expect((await get(`${base}/tasks`)).body.map((task: { specName: string; id: string; status: string }) => [task.specName, task.id, task.status]))
      .toEqual([['demo', '1', 'completed'], ['demo', '2', 'in-progress'], ['demo', '3', 'pending']]);
  });

  it('counts blocked and running tasks', async () => {
    await put(`${base}/specs/demo/tasks/3/status`, { status: 'blocked', reason: 'keys' });
    expect((await get(`${base}/specs/demo`)).body.taskProgress).toMatchObject({ total: 3, completed: 1, inProgress: 1, blocked: 1 });
  });

  it('summarises every project', async () => {
    await dashboard.writeApproval('approval_1');
    expect((await get('/api/projects/summary')).body).toEqual([
      { projectId: dashboard.projectId, specs: 1, pendingReviews: 1, lastActivity: ISO }
    ]);
  });
});
