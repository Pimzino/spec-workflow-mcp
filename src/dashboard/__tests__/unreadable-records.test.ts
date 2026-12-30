import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { join } from 'path';
import { getAllTasks } from '../activity.js';
import type { ProjectContext } from '../project-manager.js';
import { DashboardHarness } from './dashboard-harness.js';

const LOG = (id: string, purpose = 'runs') => `# Implementation Log: Task 1

**Summary:** Built it

**Timestamp:** 2026-01-05T10:00:00.000Z
**Log ID:** ${id}

## Artifacts

### Functions

#### run
- **Purpose:** ${purpose}
- **Exported:** Yes
`;
let dashboard: DashboardHarness;
const get = async (path: string) => {
  const { status, body } = await dashboard.send('GET', `${dashboard.base}${path}`);
  return { status, body };
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
});

afterEach(async () => {
  vi.useRealTimers();
  await dashboard.stop();
  vi.restoreAllMocks();
});

describe('a spec whose logs cannot be read', () => {
  beforeEach(async () => {
    await dashboard.write('specs/good/tasks.md', '- [ ] 1. First\n');
    await dashboard.write('specs/good/Implementation Logs/a.md', LOG('good-log'));
    await dashboard.write('specs/file/tasks.md', '- [ ] 1. Other\n');
    await dashboard.write('specs/file/Implementation Logs', 'not a folder');
    await dashboard.write('specs/link/tasks.md', '- [ ] 1. Linked\n');
    await fs.mkdir(join(dashboard.root, 'outside'));
    await fs.symlink(join(dashboard.root, 'outside'), dashboard.workflowPath('specs/link/Implementation Logs'), 'junction');
  });

  it('does not hide the others', async () => {
    const activity = await get('/activity');
    expect(activity.status).toBe(200);
    expect(activity.body.events.filter((event: { type: string }) => event.type === 'task-logged')).toMatchObject([{ logId: 'good-log', specName: 'good' }]);
    expect((await get('/tasks')).body.map((task: { specName: string }) => task.specName)).toEqual(['file', 'good', 'link']);
    expect((await dashboard.send('GET', '/api/projects/summary')).body).toMatchObject([{ specs: 3 }]);
  });

  it.each(['file', 'link'])('answers without logs: %s', async name => {
    expect(await get(`/specs/${name}/implementation-log`)).toEqual({ status: 200, body: { entries: [] } });
    expect(await get(`/specs/${name}/implementation-log?search=x`)).toEqual({ status: 200, body: { entries: [] } });
    expect(await get(`/specs/${name}/implementation-log/task/1/stats`)).toMatchObject({ status: 200, body: { totalImplementations: 0 } });
  });
});

it('finds logs in which a text reads Yes or No', async () => {
  await dashboard.write('specs/demo/Implementation Logs/a.md', LOG('one', 'Yes'));
  const { status, body } = await get('/specs/demo/implementation-log?search=nothing');
  expect({ status, body }).toEqual({ status: 200, body: { entries: [] } });
  expect((await get('/specs/demo/implementation-log')).body.entries[0].artifacts.functions).toEqual([{ name: 'run', purpose: 'Yes', isExported: true }]);
});

it('lists the tasks of all specs when one tasks file has just gone', async () => {
  await dashboard.write('specs/good/tasks.md', '- [ ] 1. First\n');
  const phases = { tasks: { exists: true } };
  const project = { projectPath: dashboard.project, workspacePath: dashboard.project, parser: { getAllSpecs: async () => [{ name: 'gone', phases }, { name: 'good', phases }] } };
  expect(await getAllTasks(project as unknown as ProjectContext)).toMatchObject([{ specName: 'good', id: '1' }]);
});

describe('an approval with a wrong value', () => {
  const wrong: [string, unknown][] = [
    ...['id', 'title', 'filePath', 'status', 'createdAt', 'respondedAt', 'type', 'category', 'categoryName', 'response', 'annotations']
      .flatMap((field): [string, unknown][] => [[field, { a: 1 }], [field, 5]]),
    ['title', null], ['createdAt', undefined], ['comments', 'text'], ['comments', [null]], ['comments', [{ type: 'general', comment: { a: 1 } }]],
    ['comments', [{ type: 'selection', comment: 'x', selectedText: 5 }]], ['comments', [{ type: ['general'], comment: 'x' }]],
    ['comments', [{ type: 'general', comment: 'x', timestamp: {} }]], ['comments', [{ type: 'general', comment: 'x', startOffset: '1' }]]
  ];

  it.each(wrong)('in %s (%j) does not hide the others, and protects its spec', async (field, value) => {
    await dashboard.write('specs/demo/requirements.md', '# Demo\n');
    await dashboard.writeApproval('good', { categoryName: 'other', filePath: '.spec-workflow/specs/other/design.md' });
    const old = '2020-01-01T00:00:00.000Z';
    const target = 'approvals/demo/broken.json';
    await dashboard.write(target, JSON.stringify({
      id: 'broken', title: 'Broken', filePath: '.spec-workflow/specs/demo/requirements.md', type: 'document', status: 'approved',
      category: 'spec', categoryName: 'demo', createdAt: old, respondedAt: old, [field]: value
    }));

    expect((await get('/approvals')).body.map((approval: { id: string }) => approval.id)).toEqual(['good']);
    const activity = await get('/activity');
    expect(activity.status).toBe(200);
    expect(activity.body.events.filter((event: { type: string }) => event.type.startsWith('review-'))).toMatchObject([{ approvalId: 'good' }]);
    expect((await dashboard.send('GET', '/api/projects/summary')).body).toMatchObject([{ pendingReviews: 1 }]);
    expect((await get('/specs')).body).toMatchObject([{ name: 'demo', phases: { requirements: { status: 'draft' } } }]);

    const run = async (type: string) => {
      await dashboard.send('POST', '/api/jobs', { id: type, name: type, type, enabled: false, config: { daysOld: 30 }, schedule: '0 2 * * *' });
      return (await dashboard.send('POST', `/api/jobs/${type}/run`)).body;
    };
    vi.useFakeTimers({ now: Date.now() + 40 * 24 * 60 * 60 * 1000, toFake: ['Date'] });
    expect(await run('cleanup-approvals')).toMatchObject({ itemsDeleted: 0 });
    expect(await run('cleanup-specs')).toMatchObject({ success: false, itemsArchived: 0 });
    expect(await fs.readFile(dashboard.workflowPath(target), 'utf-8')).toContain('"');
    expect(await fs.readdir(dashboard.workflowPath('specs'))).toEqual(['demo']);
  });

  it('is told apart from the records that VS Code and older versions wrote', async () => {
    await dashboard.writeApproval('vscode', {
      response: null, respondedAt: null, comments: [{ id: 'c', text: 'Rename', startLine: 1, timestamp: '2026-01-01', highlightColor: { bg: '#fff', border: '#000', name: 'x' } }]
    });
    await dashboard.writeApproval('old', { comments: [{ type: 'selection', selectedText: 'a', comment: 'b', timestamp: '2025-01-01', lineNumber: 3, highlightColor: '#fff' }] });
    expect((await get('/approvals')).body).toHaveLength(2);
  });

  it('cannot be created by a decision', async () => {
    await dashboard.writeApproval('one');
    for (const comment of [{ type: 'general', comment: 'x', timestamp: 5 }, { type: 'selection', comment: 'x', startOffset: 'a' }]) {
      expect((await dashboard.send('POST', `${dashboard.base}/approvals/one/needs-revision`, { comments: [comment] })).status).toBe(400);
    }
  });
});

it('one damaged version of a document does not hide the others', async () => {
  await dashboard.write('specs/demo/requirements.md', '# Demo\n');
  await dashboard.writeApproval('one');
  for (let version = 1; version <= 4; version++) await dashboard.send('POST', `${dashboard.base}/approvals/one/snapshot`, {});
  const snapshots = 'approvals/demo/.snapshots/requirements.md';
  const second = JSON.parse(await fs.readFile(dashboard.workflowPath(snapshots, 'snapshot-002.json'), 'utf-8'));
  await dashboard.write(`${snapshots}/snapshot-001.json`, '{"half');
  await dashboard.write(`${snapshots}/snapshot-002.json`, JSON.stringify({ ...second, approvalTitle: { a: 1 } }));
  await dashboard.write(`${snapshots}/snapshot-003.json`, JSON.stringify({ ...second, content: null }));
  expect((await get('/approvals/one/snapshots')).body).toMatchObject([{ version: 4 }]);
});
