import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ApprovalStorage } from '../../dashboard/approval-storage.js';
import { ImplementationLogManager } from '../../dashboard/implementation-log-manager.js';
import { JobScheduler } from '../../dashboard/job-scheduler.js';
import { SpecParser } from '../../dashboard/parser.js';
import { ProjectManager } from '../../dashboard/project-manager.js';
import { SpecArchiveService } from '../archive-service.js';
import { SPEC_WORKFLOW_HOME_ENV } from '../global-dir.js';
import { PathUtils } from '../path-utils.js';
import { ProjectRegistry } from '../project-registry.js';
import { WorkspaceInitializer } from '../workspace-initializer.js';

const logEntry = {
  taskId: '1', timestamp: new Date().toISOString(), summary: 'x', filesModified: [], filesCreated: [],
  statistics: { linesAdded: 0, linesRemoved: 0, filesChanged: 0 }, artifacts: {}
};
const originalHome = process.env[SPEC_WORKFLOW_HOME_ENV];
let temp: string;
let project: string;
let workflow: string;
let outside: string;

/** Every file below a folder with its content, to prove that nothing changed */
async function contents(dir: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name);
    result[path] = entry.isFile() ? await fs.readFile(path, 'utf-8') : 'folder';
  }
  return result;
}

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), 'specwf-symlink-'));
  project = join(temp, 'project');
  workflow = join(project, '.spec-workflow');
  outside = join(temp, 'outside');
  await fs.mkdir(join(workflow, 'specs', 'demo'), { recursive: true });
  await fs.writeFile(join(workflow, 'specs', 'demo', 'requirements.md'), '# Demo');
  await fs.mkdir(join(outside, 'thesis'), { recursive: true });
  await fs.writeFile(join(outside, 'thesis', 'work.txt'), 'years of work');
  process.env[SPEC_WORKFLOW_HOME_ENV] = join(temp, 'home');
});

afterEach(async () => {
  vi.useRealTimers();
  if (originalHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
  else process.env[SPEC_WORKFLOW_HOME_ENV] = originalHome;
  await fs.rm(temp, { recursive: true, force: true });
});

describe('a project with symlinks that lead outside', () => {
  let before: Record<string, string>;
  beforeEach(async () => { before = await contents(outside); });
  afterEach(async () => { expect(await contents(outside)).toEqual(before); });

  it('does not create folders there', async () => {
    await fs.symlink(outside, join(workflow, 'link'), 'junction');
    await expect(PathUtils.ensureDirWithinBases(join(workflow, 'link', 'new', 'deep'), [project])).rejects.toThrow('Path traversal');
  });

  it('does not read or write implementation logs there', async () => {
    const spec = join(workflow, 'specs', 'demo');
    await fs.symlink(outside, join(spec, 'Implementation Logs'), 'junction');
    const manager = new ImplementationLogManager(spec);
    await expect(manager.addLogEntry(logEntry)).rejects.toThrow('Not found in the project');
    await expect(manager.getAllLogs()).rejects.toThrow('Path traversal');
  });

  it('does not write snapshots there', async () => {
    const storage = new ApprovalStorage(project);
    await fs.mkdir(join(workflow, 'approvals', 'demo', '.snapshots'), { recursive: true });
    await fs.symlink(outside, join(workflow, 'approvals', 'demo', '.snapshots', 'requirements.md'), 'junction');
    const id = await storage.createApproval('t', '.spec-workflow/specs/demo/requirements.md', 'spec', 'demo');
    await expect(storage.captureSnapshot(id, 'manual')).rejects.toThrow('Path traversal');
  });

  it.each([['cleanup-specs', 'specs'], ['cleanup-archived-specs', 'archive/specs']] as const)('does not delete there in %s', async (type, folder) => {
    const link = join(workflow, folder);
    await fs.rm(link, { recursive: true, force: true });
    await fs.mkdir(join(link, '..'), { recursive: true });
    await fs.symlink(outside, link, 'junction');

    vi.useFakeTimers({ now: Date.now() + 40 * 24 * 60 * 60 * 1000, toFake: ['Date'] });
    const context = { projectId: 'p', projectPath: project, parser: new SpecParser(project), approvalStorage: new ApprovalStorage(project) };
    const scheduler = new JobScheduler({ getProjectsList: () => [context], getProject: () => context } as any);
    await scheduler.addJob({ id: 'clean', name: 'Clean', type, enabled: false, config: { daysOld: 30 }, schedule: '0 2 * * *', createdAt: '' });
    const result = await scheduler.runJobManually('clean');
    expect(result).toMatchObject({ success: false, itemsDeleted: 0 });
  });

  it('does not archive there', async () => {
    await fs.mkdir(join(workflow, 'archive'));
    await fs.symlink(outside, join(workflow, 'archive', 'specs'), 'junction');
    await expect(new SpecArchiveService(project).archiveSpec('demo')).rejects.toThrow('Path traversal');
    expect(await fs.readdir(join(workflow, 'specs'))).toEqual(['demo']);
  });

  it.each(['approvals', 'archive', 'specs', 'steering', 'templates', 'user-templates'])('still starts when %s is a link, and names it', async folder => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await fs.rm(join(workflow, folder), { recursive: true, force: true });
    await fs.symlink(outside, join(workflow, folder), 'junction');

    await new WorkspaceInitializer(project, '1.0.0').initializeWorkspace();
    expect(log.mock.calls.flat().join('\n')).toContain(`Skipping ${join(workflow, folder)}`);
    expect(await fs.readdir(workflow)).toEqual(expect.arrayContaining(['specs', 'steering', 'templates']));
    log.mockRestore();
  });

  it('keeps a project in the dashboard when approvals is a link', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await fs.symlink(outside, join(workflow, 'approvals'), 'junction');
    const projectId = await new ProjectRegistry().registerProject(project, process.pid);
    const manager = new ProjectManager();
    await manager.initialize();

    expect(manager.getProjectsList().map(entry => entry.projectId)).toEqual([projectId]);
    expect((await manager.getProject(projectId)!.parser.getAllSpecs()).map(spec => spec.name)).toEqual(['demo']);
    expect(await manager.getProject(projectId)!.approvalStorage.getAllPendingApprovals()).toEqual([]);
    expect(log.mock.calls.flat().join('\n')).toContain('link the whole .spec-workflow folder');
    await manager.stop();
    log.mockRestore();
  });

  it('does not overwrite files there at startup', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await fs.mkdir(join(workflow, 'templates'));
    await fs.symlink(join(outside, 'thesis', 'work.txt'), join(workflow, 'templates', 'design-template.md'));
    await fs.symlink(outside, join(workflow, 'specs', 'demo', 'Implementation Logs'), 'junction');
    await fs.writeFile(join(workflow, 'specs', 'demo', 'implementation-log.json'), JSON.stringify({ entries: [{ ...logEntry, id: '../../../x' }] }));
    await new WorkspaceInitializer(project, '1.0.0').initializeWorkspace();
    expect(await fs.readFile(join(workflow, 'templates', 'tasks-template.md'), 'utf-8')).toContain('Task');
    vi.restoreAllMocks();
  });
});

describe('a project whose .spec-workflow is a symlink to a shared folder', () => {
  it('works as before', async () => {
    const shared = join(temp, 'shared');
    await fs.rename(workflow, shared);
    await fs.symlink(shared, workflow, 'junction');
    await new WorkspaceInitializer(project, '1.0.0').initializeWorkspace();

    const storage = new ApprovalStorage(project);
    const id = await storage.createApproval('t', '.spec-workflow/specs/demo/requirements.md', 'spec', 'demo');
    await storage.updateApproval(id, 'approved', 'ok');
    expect((await storage.getSnapshots(id)).map(snapshot => snapshot.trigger)).toEqual(['initial', 'approved']);

    const logs = new ImplementationLogManager(join(workflow, 'specs', 'demo'));
    await logs.addLogEntry(logEntry);
    expect(await logs.getAllLogs()).toHaveLength(1);

    const archive = new SpecArchiveService(project);
    await archive.archiveSpec('demo');
    await archive.unarchiveSpec('demo');
    expect(await archive.getSpecLocation('demo')).toBe('active');
  });
});
