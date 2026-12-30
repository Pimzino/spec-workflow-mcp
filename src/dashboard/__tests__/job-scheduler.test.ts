import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { SPEC_WORKFLOW_HOME_ENV } from '../../core/global-dir.js';
import { SpecParser } from '../../core/parser.js';
import { AutomationJob } from '../../types.js';
import { ApprovalStorage } from '../approval-storage.js';
import { JobScheduler } from '../job-scheduler.js';

const originalHome = process.env[SPEC_WORKFLOW_HOME_ENV];
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
let temp: string;
let workflow: string;
let scheduler: JobScheduler;

async function run(type: AutomationJob['type']) {
  await scheduler.addJob({ id: type, name: type, type, enabled: false, config: { daysOld: 30 }, schedule: '0 2 * * *', createdAt: '' });
  return scheduler.runJobManually(type);
}

/** The change time of a file cannot be set, so the tests move the clock instead. */
function daysLater(days: number) {
  vi.useFakeTimers({ now: Date.now() + days * 24 * 60 * 60 * 1000, toFake: ['Date'] });
}

async function writeSpec(folder: string, name: string) {
  await fs.mkdir(join(workflow, folder, name, 'Implementation Logs'), { recursive: true });
  await fs.writeFile(join(workflow, folder, name, 'design.md'), '# Design');
}

async function writeApproval(id: string, name: string, fields: object) {
  const dir = join(workflow, 'approvals', name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(join(dir, `${id}.json`), JSON.stringify({ id, filePath: `.spec-workflow/specs/${name}/design.md`, categoryName: name, ...fields }));
}

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  temp = await fs.mkdtemp(join(tmpdir(), 'specwf-jobs-'));
  process.env[SPEC_WORKFLOW_HOME_ENV] = join(temp, 'home');
  workflow = join(temp, 'project', '.spec-workflow');
  const projectPath = join(temp, 'project');
  const context = { projectId: 'p', projectPath, parser: new SpecParser(projectPath), approvalStorage: new ApprovalStorage(projectPath) };
  scheduler = new JobScheduler({ getProjectsList: () => [context], getProject: () => context } as any);
});

afterEach(async () => {
  vi.useRealTimers();
  await scheduler.shutdown();
  vi.restoreAllMocks();
  if (originalHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
  else process.env[SPEC_WORKFLOW_HOME_ENV] = originalHome;
  await fs.rm(temp, { recursive: true, force: true });
});

describe('cleanup jobs', () => {
  it('never delete approvals that wait for an answer or were answered recently', async () => {
    const old = daysAgo(90).toISOString();
    await writeApproval('waiting', 'a', { status: 'pending', createdAt: old });
    await writeApproval('answered-now', 'a', { status: 'approved', createdAt: old, respondedAt: new Date().toISOString() });
    await writeApproval('answered-long-ago', 'a', { status: 'approved', createdAt: old, respondedAt: old });
    await writeApproval('odd-date', 'a', { status: 'rejected', createdAt: 'yesterday' });
    expect(await run('cleanup-approvals')).toMatchObject({ success: true, itemsProcessed: 4, itemsDeleted: 1 });
    expect((await fs.readdir(join(workflow, 'approvals', 'a'))).sort()).toEqual(['answered-now.json', 'odd-date.json', 'waiting.json']);
  });

  it('record manual runs', async () => {
    const result = await run('cleanup-approvals');
    expect(await scheduler.getJobExecutionHistory('cleanup-approvals')).toMatchObject([{ jobId: 'cleanup-approvals', success: true, executedAt: result.startTime }]);
    expect(await scheduler.getJobStats('cleanup-approvals')).toMatchObject({ totalExecutions: 1 });
    expect((await scheduler.getJob('cleanup-approvals'))?.lastRun).toBe(result.startTime);
  });
});

describe.each([
  { type: 'cleanup-specs', specs: 'specs', approvals: 'approvals' },
  { type: 'cleanup-archived-specs', specs: 'archive/specs', approvals: 'archive/approvals' }
] as const)('$type', ({ type, specs, approvals }) => {
  const left = async () => (await fs.readdir(join(workflow, specs))).sort();
  const write = async (path: string, content: unknown) => {
    const target = join(workflow, path);
    await fs.mkdir(join(target, '..'), { recursive: true });
    await fs.writeFile(target, typeof content === 'string' ? content : JSON.stringify(content));
  };
  const approval = (name: string, status: string, fields: object = {}) => ({
    id: 'a', filePath: `.spec-workflow/specs/${name}/design.md`, categoryName: name, status, createdAt: daysAgo(90).toISOString(), ...fields
  });

  beforeEach(async () => {
    await writeSpec(specs, 'spec');
    await writeSpec(specs, 'old');
  });

  it('deletes only what nobody touched, with its approvals', async () => {
    await write(`${approvals}/old/a.json`, approval('old', 'approved', { respondedAt: daysAgo(80).toISOString() }));
    await write(`${approvals}/other/b.json`, approval('something-else', 'pending'));
    daysLater(40);
    await fs.writeFile(join(workflow, specs, 'spec', 'Implementation Logs', 'log.md'), 'log');
    await fs.utimes(join(workflow, specs, 'spec', 'Implementation Logs', 'log.md'), new Date(), new Date());
    expect(await run(type)).toMatchObject({ success: true, itemsProcessed: 2, itemsDeleted: 1 });
    expect(await left()).toEqual(['spec']);
    expect(await fs.readdir(join(workflow, approvals))).toEqual(['other']);
  });

  it.each([
    ['its own folder', `${approvals}/spec/a.json`, approval('spec', 'pending')],
    ['another folder, named by the path', `${approvals}/other/a.json`, approval('spec', 'pending', { categoryName: 'other' })],
    ['the folder of active approvals', 'approvals/other/a.json', approval('spec', 'pending', { categoryName: 'other' })],
    ['another folder, with a Windows path in other letters', `${approvals}/other/a.json`, approval('x', 'pending', { filePath: 'C:\\p\\.spec-workflow\\specs\\SPEC\\design.md', categoryName: 'other' })],
    ['another folder, named by the category', `${approvals}/other/a.json`, approval('x', 'pending', { categoryName: 'spec' })],
    ['an unknown status', `${approvals}/spec/a.json`, approval('spec', 'on-hold')]
  ])('keeps a spec with a pending approval in %s', async (_where, path, content) => {
    await write(path, content);
    daysLater(40);
    expect(await run(type)).toMatchObject({ success: true, itemsDeleted: 1 });
    expect(await left()).toEqual(['spec']);
  });

  it.each(['approved', 'rejected', 'needs-revision'])('keeps an old spec that was %s a moment ago', async status => {
    daysLater(40);
    await write(`${approvals}/other/a.json`, approval('spec', status, { categoryName: 'other', respondedAt: new Date().toISOString() }));
    expect(await run(type)).toMatchObject({ itemsDeleted: 1 });
    expect(await left()).toEqual(['spec']);
  });

  it('keeps an old spec with a new request or a date that makes no sense', async () => {
    daysLater(40);
    await write(`${approvals}/spec/a.json`, approval('spec', 'approved', { createdAt: new Date().toISOString() }));
    await write(`${approvals}/old/a.json`, approval('old', 'approved', { respondedAt: 'yesterday' }));
    expect(await run(type)).toMatchObject({ itemsDeleted: 0 });
  });

  it('keeps an old spec when the agent already deleted the approval', async () => {
    const trace = `${approvals}/other/.snapshots/design.md/metadata.json`;
    await write(`${approvals}/other/.snapshots/.DS_Store`, 'not a folder');
    await write(trace, { filePath: '.spec-workflow/specs/spec/design.md', currentVersion: 0, snapshots: [] });
    daysLater(40);
    await fs.utimes(join(workflow, trace), new Date(), new Date());
    await fs.mkdir(join(workflow, approvals, 'old'), { recursive: true });
    await fs.utimes(join(workflow, approvals, 'old'), new Date(), new Date());
    expect(await run(type)).toMatchObject({ success: true, itemsDeleted: 0 });
  });

  it.each(['{"half', 'null', '{"id":"a"}'])('deletes nothing when an approval reads %s', async content => {
    await write(`${approvals}/other/a.json`, content);
    daysLater(40);
    expect(await run(type)).toMatchObject({ success: false, itemsDeleted: 0, error: expect.stringContaining('could not be read') });
    expect(await left()).toEqual(['old', 'spec']);
  });

  it('keeps files that were restored with their old dates', async () => {
    for (const path of ['spec/design.md', 'spec/Implementation Logs', 'spec']) await fs.utimes(join(workflow, specs, path), daysAgo(90), daysAgo(90));
    expect(await run(type)).toMatchObject({ success: true, itemsDeleted: 0 });
  });
});

it('one project with unreadable approvals does not stop the cleanup of the others', async () => {
  const contexts = ['one', 'two'].map(name => {
    const projectPath = join(temp, name);
    return { projectId: name, projectPath, parser: new SpecParser(projectPath), approvalStorage: new ApprovalStorage(projectPath) };
  });
  for (const { projectPath } of contexts) await fs.mkdir(join(projectPath, '.spec-workflow', 'specs', 'old'), { recursive: true });
  await fs.mkdir(join(contexts[0].projectPath, '.spec-workflow', 'approvals', 'x'), { recursive: true });
  await fs.writeFile(join(contexts[0].projectPath, '.spec-workflow', 'approvals', 'x', 'a.json'), '{');
  scheduler = new JobScheduler({ getProjectsList: () => contexts, getProject: (id: string) => contexts.find(context => context.projectId === id) } as any);
  daysLater(40);
  expect(await run('cleanup-specs')).toMatchObject({ success: false, itemsDeleted: 1 });
  expect(await fs.readdir(join(contexts[0].projectPath, '.spec-workflow', 'specs'))).toEqual(['old']);
});

it('never deletes the pending one of two approvals with the same id', async () => {
  await writeApproval('same', 'a', { status: 'pending', createdAt: daysAgo(90).toISOString() });
  await writeApproval('same', 'b', { status: 'approved', createdAt: daysAgo(90).toISOString() });
  expect(await run('cleanup-approvals')).toMatchObject({ itemsDeleted: 1 });
  expect(await fs.readdir(join(workflow, 'approvals', 'a'))).toEqual(['same.json']);
  expect(await fs.readdir(join(workflow, 'approvals', 'b'))).toEqual([]);
});
