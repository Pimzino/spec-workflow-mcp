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

async function age(dir: string, days: number) {
  for (const entry of await fs.readdir(dir, { recursive: true })) await fs.utimes(join(dir, entry), daysAgo(days), daysAgo(days));
  await fs.utimes(dir, daysAgo(days), daysAgo(days));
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

  it.each([['cleanup-specs', 'specs', 'approvals'], ['cleanup-archived-specs', 'archive/specs', 'archive/approvals']] as const)(
    '%s goes by the newest change inside a spec', async (type, folder, approvals) => {
      for (const name of ['old', 'active']) {
        await fs.mkdir(join(workflow, folder, name, 'Implementation Logs'), { recursive: true });
        await fs.writeFile(join(workflow, folder, name, 'design.md'), '# Design');
        await fs.writeFile(join(workflow, folder, name, 'Implementation Logs', 'log.md'), 'log');
        await fs.mkdir(join(workflow, approvals, name), { recursive: true });
        await age(join(workflow, folder, name), 90);
      }
      await fs.utimes(join(workflow, folder, 'active', 'Implementation Logs', 'log.md'), new Date(), new Date());

      expect(await run(type)).toMatchObject({ success: true, itemsProcessed: 2, itemsDeleted: 1 });
      expect(await fs.readdir(join(workflow, folder))).toEqual(['active']);
      expect(await fs.readdir(join(workflow, approvals))).toEqual(['active']);
    }
  );

  it('keep an old spec that waits for an answer', async () => {
    await fs.mkdir(join(workflow, 'specs', 'old'), { recursive: true });
    await age(join(workflow, 'specs'), 90);
    await writeApproval('waiting', 'old', { status: 'pending', createdAt: daysAgo(90).toISOString() });
    expect(await run('cleanup-specs')).toMatchObject({ itemsProcessed: 1, itemsDeleted: 0 });
  });

  it('record manual runs', async () => {
    const result = await run('cleanup-approvals');
    expect(await scheduler.getJobExecutionHistory('cleanup-approvals')).toMatchObject([{ jobId: 'cleanup-approvals', success: true, executedAt: result.startTime }]);
    expect(await scheduler.getJobStats('cleanup-approvals')).toMatchObject({ totalExecutions: 1 });
    expect((await scheduler.getJob('cleanup-approvals'))?.lastRun).toBe(result.startTime);
  });
});
