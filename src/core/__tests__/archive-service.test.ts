import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ApprovalStorage } from '../../dashboard/approval-storage.js';
import { ImplementationLogManager } from '../../dashboard/implementation-log-manager.js';
import { SpecArchiveService } from '../archive-service.js';
import { SpecParser } from '../parser.js';

let project: string;
let workflow: string;
let archive: SpecArchiveService;
let storage: ApprovalStorage;
let parser: SpecParser;

const writeSpec = async (name: string, content: string) => {
  await fs.mkdir(join(workflow, 'specs', name), { recursive: true });
  await fs.writeFile(join(workflow, 'specs', name, 'requirements.md'), content);
};
const request = (name: string) => storage.createApproval(name, `.spec-workflow/specs/${name}/requirements.md`, 'spec', name);
const pending = async () => (await storage.getAllPendingApprovals()).map(approval => approval.id);
const names = async (active: boolean) => (active ? await parser.getAllSpecs() : await parser.getAllArchivedSpecs()).map(spec => spec.name);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  project = await fs.mkdtemp(join(tmpdir(), 'specwf-archive-'));
  workflow = join(project, '.spec-workflow');
  archive = new SpecArchiveService(project);
  storage = new ApprovalStorage(project);
  parser = new SpecParser(project);
  await writeSpec('login', '# Login v1');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(project, { recursive: true, force: true });
});

describe('archiving', () => {
  it('takes the approvals along and brings them back', async () => {
    const approved = await request('login');
    await storage.updateApproval(approved, 'approved', 'ok');
    await storage.deleteApproval(approved);
    await archive.archiveSpec('login');
    expect((await parser.getArchivedSpec('login'))?.phases.requirements.status).toBe('approved');
    await archive.unarchiveSpec('login');
    expect((await parser.getSpec('login'))?.phases.requirements.status).toBe('approved');

    const waiting = await request('login');
    await archive.archiveSpec('login');
    expect(await pending()).toEqual([]);
    await archive.unarchiveSpec('login');
    expect(await pending()).toEqual([waiting]);
  });

  it('works when the name was used before', async () => {
    expect(await archive.archiveSpec('login')).toBe('login');
    await writeSpec('login', '# Login v2');
    const id = await request('login');
    expect(await archive.archiveSpec('login')).toBe('login-2');
    expect(await names(false)).toEqual(['login', 'login-2']);
    expect(await fs.readFile(join(workflow, 'archive/specs/login/requirements.md'), 'utf-8')).toBe('# Login v1');

    // The restored approval must show its own document, not that of the new spec with the old name
    await writeSpec('login', '# Login v3');
    await archive.unarchiveSpec('login-2');
    expect(await storage.getCurrentFileContent(id)).toBe('# Login v2');
    expect((await parser.getSpec('login-2'))?.phases.requirements.status).toBe('in-review');
    expect((await parser.getSpec('login'))?.phases.requirements.status).toBe('draft');
  });

  it('is not undone by reading the logs of an archived spec', async () => {
    await archive.archiveSpec('login');
    expect(await new ImplementationLogManager(join(workflow, 'specs', 'login')).getAllLogs()).toEqual([]);
    expect(await names(true)).toEqual([]);
    await archive.unarchiveSpec('login');
    expect(await names(true)).toEqual(['login']);
  });

  it('restores over an empty leftover folder but never over a real spec', async () => {
    await archive.archiveSpec('login');
    await fs.mkdir(join(workflow, 'specs', 'login', 'Implementation Logs'), { recursive: true });
    await archive.unarchiveSpec('login');
    expect((await parser.getSpec('login'))?.phases.requirements.exists).toBe(true);

    await archive.archiveSpec('login');
    await writeSpec('login', '# New');
    await expect(archive.unarchiveSpec('login')).rejects.toThrow('already exists in active specs');
    expect(await fs.readFile(join(workflow, 'specs/login/requirements.md'), 'utf-8')).toBe('# New');
  });

  it.each(['EXDEV', 'EPERM'])('copies when a rename fails with %s', async code => {
    const id = await request('login');
    const past = new Date('2026-01-01T00:00:00Z');
    await fs.utimes(join(workflow, 'specs/login/requirements.md'), past, past);
    vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(new Error(code), { code }));
    await archive.archiveSpec('login');
    expect([await names(true), await names(false), await pending()]).toEqual([[], ['login'], []]);
    expect((await parser.getArchivedSpec('login'))?.phases.requirements.lastModified).toBe(past.toISOString());
    await archive.unarchiveSpec('login');
    expect(await pending()).toEqual([id]);
  });

  it.skipIf(process.platform === 'win32')('keeps relative links when it copies', async () => {
    await fs.writeFile(join(workflow, 'specs/login/real.svg'), '<svg/>');
    await fs.symlink('real.svg', join(workflow, 'specs/login/link.svg'));
    vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(new Error('EXDEV'), { code: 'EXDEV' }));
    await archive.archiveSpec('login');
    expect(await fs.readlink(join(workflow, 'archive/specs/login/link.svg'))).toBe('real.svg');
  });

  it.skipIf(process.platform === 'win32')('does not take a linked folder away from where it is shared', async () => {
    await fs.mkdir(join(workflow, 'shared'));
    await fs.rename(join(workflow, 'specs/login'), join(workflow, 'shared/login'));
    await fs.symlink('../shared/login', join(workflow, 'specs/login'));
    await expect(archive.archiveSpec('login')).rejects.toThrow('is a link');
    expect(await fs.readFile(join(workflow, 'shared/login/requirements.md'), 'utf-8')).toBe('# Login v1');
  });

  it('does not lose what is written while it copies', async () => {
    const cp = fs.cp;
    vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(new Error('EXDEV'), { code: 'EXDEV' }));
    vi.spyOn(fs, 'cp').mockImplementation(async (...args) => {
      await cp(...args);
      await fs.writeFile(join(workflow, 'specs/login/design.md'), '# Late');
    });
    await expect(archive.archiveSpec('login')).rejects.toThrow('try again');
    expect([await names(true), await names(false)]).toEqual([['login'], []]);
  });

  it('takes along approvals that are filed under another name', async () => {
    const id = await storage.createApproval('x', '.spec-workflow/specs/login/requirements.md', 'spec', 'other');
    await archive.archiveSpec('login');
    await writeSpec('login', '# Login v2');
    expect(await pending()).toEqual([]);
    await archive.archiveSpec('login');
    await archive.unarchiveSpec('login');
    expect(await pending()).toEqual([id]);
  });

  it('never restores over a folder that cannot be read', async () => {
    await archive.archiveSpec('login');
    await writeSpec('login', '# New');
    vi.spyOn(fs, 'readdir').mockRejectedValueOnce(Object.assign(new Error('EACCES'), { code: 'EACCES' }));
    await expect(archive.unarchiveSpec('login')).rejects.toThrow('EACCES');
    expect(await fs.readFile(join(workflow, 'specs/login/requirements.md'), 'utf-8')).toBe('# New');
  });

  it('leaves the spec in place when the copy fails', async () => {
    vi.spyOn(fs, 'rename').mockRejectedValue(Object.assign(new Error('EXDEV'), { code: 'EXDEV' }));
    vi.spyOn(fs, 'cp').mockRejectedValue(new Error('disk full'));
    await expect(archive.archiveSpec('login')).rejects.toThrow('disk full');
    expect([await names(true), await names(false)]).toEqual([['login'], []]);
  });
});

it('searches the logs of one task only', async () => {
  const logs = new ImplementationLogManager(join(workflow, 'specs', 'login'));
  for (const taskId of ['1', '2']) {
    await logs.addLogEntry({
      taskId, summary: 'Added form', timestamp: new Date().toISOString(), filesModified: [], filesCreated: [],
      statistics: { linesAdded: 1, linesRemoved: 0, filesChanged: 1 }, artifacts: { functions: [{ name: 'f', purpose: 'p', location: 'l', isExported: true }] }
    });
  }
  expect((await logs.searchLogs('form', '2')).map(entry => entry.taskId)).toEqual(['2']);
  expect(await logs.searchLogs('form')).toHaveLength(2);
  expect((await logs.getTaskLogs('1'))[0].artifacts).toEqual({ functions: [{ name: 'f', purpose: 'p', location: 'l', isExported: true }] });
});
