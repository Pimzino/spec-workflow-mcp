import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import * as cron from 'node-cron';
import { tmpdir } from 'os';
import { join } from 'path';
import { SpecArchiveService } from '../../core/archive-service.js';
import { SPEC_WORKFLOW_HOME_ENV } from '../../core/global-dir.js';
import { SpecParser } from '../../core/parser.js';
import { AutomationJob } from '../../types.js';
import { ApprovalStorage } from '../approval-storage.js';
import { JobScheduler } from '../job-scheduler.js';

// Still works, and counts what the library is asked
vi.mock('node-cron', { spy: true });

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
  await fs.writeFile(join(dir, `${id}.json`), JSON.stringify({ id, title: id, filePath: `.spec-workflow/specs/${name}/design.md`, categoryName: name, ...fields }));
}

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // The real path, because the code under test resolves links and Windows short names
  temp = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'specwf-jobs-')));
  process.env[SPEC_WORKFLOW_HOME_ENV] = join(temp, 'home');
  workflow = join(temp, 'project', '.spec-workflow');
  const projectPath = join(temp, 'project');
  const context = { projectId: 'p', projectPath, parser: new SpecParser(projectPath), approvalStorage: new ApprovalStorage(projectPath), archiveService: new SpecArchiveService(projectPath) };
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
  { type: 'cleanup-specs', specs: 'specs', approvals: 'approvals', taken: (count: number) => ({ itemsArchived: count, itemsDeleted: 0 }) },
  { type: 'cleanup-archived-specs', specs: 'archive/specs', approvals: 'archive/approvals', taken: (count: number) => ({ itemsArchived: 0, itemsDeleted: count }) }
] as const)('$type', ({ type, specs, approvals, taken }) => {
  const left = async () => (await fs.readdir(join(workflow, specs))).sort();
  const write = async (path: string, content: unknown) => {
    const target = join(workflow, path);
    await fs.mkdir(join(target, '..'), { recursive: true });
    await fs.writeFile(target, typeof content === 'string' ? content : JSON.stringify(content));
  };
  const approval = (name: string, status: string, fields: object = {}) => ({
    id: 'a', title: 'a', filePath: `.spec-workflow/specs/${name}/design.md`, categoryName: name, status, createdAt: daysAgo(90).toISOString(), ...fields
  });

  beforeEach(async () => {
    await writeSpec(specs, 'spec');
    await writeSpec(specs, 'old');
  });

  it('takes only what nobody touched, with its approvals', async () => {
    await write(`${approvals}/old/a.json`, approval('old', 'approved', { respondedAt: daysAgo(80).toISOString() }));
    await write(`${approvals}/other/b.json`, approval('something-else', 'pending'));
    daysLater(40);
    await fs.writeFile(join(workflow, specs, 'spec', 'Implementation Logs', 'log.md'), 'log');
    await fs.utimes(join(workflow, specs, 'spec', 'Implementation Logs', 'log.md'), new Date(), new Date());
    expect(await run(type)).toMatchObject({ success: true, itemsProcessed: 2, ...taken(1) });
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
    expect(await run(type)).toMatchObject({ success: true, ...taken(1) });
    expect(await left()).toEqual(['spec']);
  });

  it.each(['approved', 'rejected', 'needs-revision'])('keeps an old spec that was %s a moment ago', async status => {
    daysLater(40);
    await write(`${approvals}/other/a.json`, approval('spec', status, { categoryName: 'other', respondedAt: new Date().toISOString() }));
    expect(await run(type)).toMatchObject({ ...taken(1) });
    expect(await left()).toEqual(['spec']);
  });

  it('keeps an old spec with a new request or a date that makes no sense', async () => {
    daysLater(40);
    await write(`${approvals}/spec/a.json`, approval('spec', 'approved', { createdAt: new Date().toISOString() }));
    await write(`${approvals}/old/a.json`, approval('old', 'approved', { respondedAt: 'yesterday' }));
    expect(await run(type)).toMatchObject({ ...taken(0) });
  });

  it('keeps an old spec when the agent already deleted the approval', async () => {
    const trace = `${approvals}/other/.snapshots/design.md/metadata.json`;
    await write(`${approvals}/other/.snapshots/.DS_Store`, 'not a folder');
    await write(trace, { filePath: '.spec-workflow/specs/spec/design.md', currentVersion: 0, snapshots: [] });
    daysLater(40);
    await fs.utimes(join(workflow, trace), new Date(), new Date());
    await fs.mkdir(join(workflow, approvals, 'old'), { recursive: true });
    await fs.utimes(join(workflow, approvals, 'old'), new Date(), new Date());
    expect(await run(type)).toMatchObject({ success: true, ...taken(0) });
  });

  it.each(['{"half', 'null', '{"id":"a"}'])('takes nothing when an approval reads %s', async content => {
    await write(`${approvals}/other/a.json`, content);
    daysLater(40);
    expect(await run(type)).toMatchObject({ success: false, ...taken(0), error: expect.stringContaining('could not be read') });
    expect(await left()).toEqual(['old', 'spec']);
  });

  it('keeps files that were restored with their old dates', async () => {
    for (const path of ['spec/design.md', 'spec/Implementation Logs', 'spec']) await fs.utimes(join(workflow, specs, path), daysAgo(90), daysAgo(90));
    expect(await run(type)).toMatchObject({ success: true, ...taken(0) });
  });
});

describe('old active specs', () => {
  const archived = (name: string) => join(workflow, 'archive', 'specs', name, 'design.md');

  it('go to the archive with their approvals, and come back whole', async () => {
    await writeSpec('specs', 'old');
    await writeApproval('a', 'old', { status: 'approved', createdAt: daysAgo(90).toISOString() });
    daysLater(40);
    expect(await run('cleanup-specs')).toMatchObject({ success: true, itemsProcessed: 1, itemsArchived: 1, itemsDeleted: 0 });
    expect(await fs.readFile(archived('old'), 'utf-8')).toBe('# Design');
    expect(await fs.readdir(join(workflow, 'archive', 'approvals', 'old'))).toEqual(['a.json']);
    expect(await scheduler.getJobExecutionHistory('cleanup-specs')).toMatchObject([{ itemsArchived: 1, itemsDeleted: 0 }]);
    expect(await scheduler.getJobStats('cleanup-specs')).toMatchObject({ totalItemsArchived: 1, totalItemsDeleted: 0 });

    await new SpecArchiveService(join(temp, 'project')).unarchiveSpec('old');
    expect(await fs.readdir(join(workflow, 'approvals', 'old'))).toEqual(['a.json']);
    // Restoring counts as use, or the next run would archive it again
    expect(await scheduler.runJobManually('cleanup-specs')).toMatchObject({ itemsArchived: 0 });
  });

  it('get a number when the archive has that name, so that none is lost', async () => {
    await writeSpec('archive/specs', 'old');
    await fs.writeFile(archived('old'), '# First');
    await writeSpec('specs', 'old');
    daysLater(40);
    expect(await run('cleanup-specs')).toMatchObject({ success: true, itemsArchived: 1 });
    expect(await fs.readFile(archived('old'), 'utf-8')).toBe('# First');
    expect(await fs.readFile(archived('old-2'), 'utf-8')).toBe('# Design');
    expect(await fs.readdir(join(workflow, 'specs'))).toEqual([]);
  });

  it('stay in the archive for the whole age limit, however old their files are', async () => {
    await writeSpec('specs', 'old');
    // The clock moves but the file system does not, so its change time cannot help here. Some never set it.
    daysLater(400);
    expect(await run('cleanup-specs')).toMatchObject({ itemsArchived: 1 });
    expect(await run('cleanup-archived-specs')).toMatchObject({ itemsProcessed: 1, itemsDeleted: 0 });
    daysLater(29);
    expect(await scheduler.runJobManually('cleanup-archived-specs')).toMatchObject({ itemsDeleted: 0 });
    daysLater(2);
    expect(await scheduler.runJobManually('cleanup-archived-specs')).toMatchObject({ itemsDeleted: 1 });
    expect(await fs.readdir(join(workflow, 'archive', 'specs'))).toEqual([]);
  });

  it('stay where they are when archiving fails', async () => {
    await writeSpec('specs', 'old');
    daysLater(40);
    const rename = fs.rename;
    vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      if (String(from).startsWith(workflow)) throw new Error('no');
      await rename(from, to);
    });
    expect(await run('cleanup-specs')).toMatchObject({
      success: false, error: expect.stringContaining('could not be cleaned up: 1'), itemsProcessed: 1, itemsArchived: 0, itemsDeleted: 0
    });
    expect(await fs.readdir(join(workflow, 'specs'))).toEqual(['old']);
  });
});

describe('jobs saved by an older version', () => {
  const saveJob = (schedule: string) => fs.mkdir(join(temp, 'home'), { recursive: true }).then(() => fs.writeFile(join(temp, 'home', 'settings.json'), JSON.stringify({
    automationJobs: [{ id: 'saved', name: 'Weekly', type: 'cleanup-specs', enabled: true, config: { daysOld: 30 }, schedule, createdAt: '' }]
  })));

  it.each(['0 3 * * 0', '0 3 ? * SUN', '0 3 1 * ?'])('run at the start with the schedule %s and archive', async schedule => {
    await writeSpec('specs', 'old');
    await saveJob(schedule);
    daysLater(40);
    await scheduler.initialize();
    expect(await scheduler.getJobExecutionHistory('saved')).toMatchObject([{ success: true, itemsArchived: 1, itemsDeleted: 0 }]);
    expect(await scheduler.getJob('saved')).toMatchObject({ schedule, enabled: true });
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(`Scheduled job "Weekly" with cron: ${schedule}`);
  });

  it.each([['a long text', `0 2 * * ${'0,'.repeat(50)}0`], ['a long number', '0 2 * * 100'], ['no text', 5]])('never reach the library with %s as schedule', async (_what, schedule) => {
    await saveJob(schedule as string);
    await scheduler.initialize();
    expect(cron.validate).not.toHaveBeenCalled();
    expect(cron.schedule).not.toHaveBeenCalled();
    expect(await scheduler.getAllJobs()).toMatchObject([{ id: 'saved', problem: 'Invalid cron schedule' }]);
    expect(await scheduler.getJobExecutionHistory('saved')).toMatchObject([{ success: false, error: 'Invalid cron schedule' }]);
    await scheduler.updateJob('saved', { schedule: '0 2 * * 0' });
    expect(cron.schedule).toHaveBeenCalledOnce();
    expect(await scheduler.getAllJobs()).toEqual([expect.not.objectContaining({ problem: expect.anything() })]);
  });

  it('keep the old results in their history', async () => {
    await fs.mkdir(join(temp, 'home'), { recursive: true });
    await fs.writeFile(join(temp, 'home', 'job-execution-history.json'), JSON.stringify({
      executions: [{ jobId: 'saved', jobName: 'Weekly', jobType: 'cleanup-specs', executedAt: '', success: true, duration: 1, itemsProcessed: 3, itemsDeleted: 2 }, { jobId: 'saved', jobName: 'Weekly', jobType: 'cleanup-specs', executedAt: '', success: false, duration: 1, itemsProcessed: 3, itemsDeleted: 1 }]
    }));
    expect(await scheduler.getJobStats('saved')).toMatchObject({ failedExecutions: 1, totalItemsDeleted: 3, totalItemsArchived: 0 });
  });
});

it.each(['? 3 * * 0', '0 ? * * 0', '0 3 * ? 0', '0 3 ?? * 0', '? ? ? ? ?', '0 0 ? * * SUN', '0 0 2 ? * SUN', '@weekly'])('a schedule such as %s is refused', async schedule => {
  await expect(scheduler.addJob({ id: 'x', name: 'x', type: 'cleanup-specs', enabled: false, config: { daysOld: 30 }, schedule, createdAt: '' })).rejects.toThrow('Invalid cron schedule');
});

it('one project with unreadable approvals does not stop the cleanup of the others', async () => {
  const contexts = ['one', 'two'].map(name => {
    const projectPath = join(temp, name);
    return { projectId: name, projectPath, parser: new SpecParser(projectPath), approvalStorage: new ApprovalStorage(projectPath), archiveService: new SpecArchiveService(projectPath) };
  });
  for (const { projectPath } of contexts) await fs.mkdir(join(projectPath, '.spec-workflow', 'specs', 'old'), { recursive: true });
  await fs.mkdir(join(contexts[0].projectPath, '.spec-workflow', 'approvals', 'x'), { recursive: true });
  await fs.writeFile(join(contexts[0].projectPath, '.spec-workflow', 'approvals', 'x', 'a.json'), '{');
  scheduler = new JobScheduler({ getProjectsList: () => contexts, getProject: (id: string) => contexts.find(context => context.projectId === id) } as any);
  daysLater(40);
  expect(await run('cleanup-specs')).toMatchObject({ success: false, itemsArchived: 1 });
  expect(await scheduler.getJobStats('cleanup-specs')).toMatchObject({ failedExecutions: 1, totalItemsArchived: 1 });
  expect(await fs.readdir(join(contexts[0].projectPath, '.spec-workflow', 'specs'))).toEqual(['old']);
});

it('never deletes the pending one of two approvals with the same id', async () => {
  await writeApproval('same', 'a', { status: 'pending', createdAt: daysAgo(90).toISOString() });
  await writeApproval('same', 'b', { status: 'approved', createdAt: daysAgo(90).toISOString() });
  expect(await run('cleanup-approvals')).toMatchObject({ itemsDeleted: 1 });
  expect(await fs.readdir(join(workflow, 'approvals', 'a'))).toEqual(['same.json']);
  expect(await fs.readdir(join(workflow, 'approvals', 'b'))).toEqual([]);
});
