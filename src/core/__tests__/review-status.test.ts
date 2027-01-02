import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ApprovalStorage } from '../../dashboard/approval-storage.js';
import { SpecParser } from '../parser.js';

let project: string;
let storage: ApprovalStorage;
let parser: SpecParser;
const specFile = (name: string) => `.spec-workflow/specs/demo/${name}.md`;
const write = (name: string, content: string) => fs.writeFile(join(project, specFile(name)), content);
const request = (name: string) => storage.createApproval(name, specFile(name), 'spec', 'demo');
const status = async (name: 'requirements' | 'design' | 'tasks' = 'design') => (await parser.getSpec('demo'))?.phases[name].status;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  project = await fs.mkdtemp(join(tmpdir(), 'specwf-review-'));
  await fs.mkdir(join(project, '.spec-workflow', 'specs', 'demo'), { recursive: true });
  storage = new ApprovalStorage(project);
  parser = new SpecParser(project);
  await write('design', '# Design\n');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(project, { recursive: true, force: true });
});

describe('review status', () => {
  it('follows a document through review, also after the agent deletes the approval', async () => {
    expect(await status('requirements')).toBe('missing');
    expect(await status()).toBe('draft');

    const first = await request('design');
    expect(await status()).toBe('in-review');

    await storage.updateApproval(first, 'needs-revision', 'fix');
    expect(await status()).toBe('changes-requested');
    await storage.deleteDecided(first);
    expect(await status()).toBe('changes-requested');
    await write('design', '# Design 2\n');
    expect(await status()).toBe('draft');

    const second = await request('design');
    await storage.updateApproval(second, 'approved', 'ok');
    expect(await status()).toBe('approved');
    expect((await parser.getSpec('demo'))?.phases.design.approved).toBe(true);
    await storage.deleteDecided(second);
    expect(await status()).toBe('approved');

    await write('design', '# Design 3\n');
    expect(await status()).toBe('draft');
    await write('design', '# Design 2\r\n');
    expect(await status()).toBe('approved');
  });

  it('is changes-requested after a rejection until the document changes', async () => {
    const id = await request('design');
    await storage.updateApproval(id, 'rejected', 'no');
    expect(await status()).toBe('changes-requested');
    const later = new Date(Date.now() + 5000);
    await fs.utimes(join(project, specFile('design')), later, later);
    expect(await status()).toBe('changes-requested');
    await write('design', '# Design 2\n');
    expect(await status()).toBe('draft');
  });

  it('forgets an approval that was undone or followed by a rejection', async () => {
    const undone = await request('design');
    const { respondedAt } = await storage.updateApproval(undone, 'approved', 'ok');
    await storage.revertToPending(undone, respondedAt!);
    expect(await status()).toBe('in-review');
    await fs.rm(join(project, `.spec-workflow/approvals/demo/${undone}.json`));
    expect(await status()).toBe('draft');

    const approved = await request('design');
    await storage.updateApproval(approved, 'approved', 'ok');
    await storage.deleteDecided(approved);
    const rejected = await request('design');
    await storage.updateApproval(rejected, 'rejected', 'no');
    await storage.deleteDecided(rejected);
    expect(await status()).toBe('draft');
  });

  it('keeps tasks approved while they are worked on', async () => {
    await write('tasks', '- [ ] 1. First\n- [ ] 2. Second\n');
    const id = await request('tasks');
    await storage.updateApproval(id, 'approved', 'ok');
    await storage.deleteDecided(id);
    await write('tasks', '- [x] 1. First\n- [~] 2. Second\n  - _Blocked: waiting_\n');
    expect(await status('tasks')).toBe('approved');
    await write('tasks', '- [x] 1. First\n- [ ] 2. Something else\n');
    expect(await status('tasks')).toBe('draft');
  });

  it('ignores approvals for another file of the same name', async () => {
    await fs.mkdir(join(project, 'docs'));
    await fs.writeFile(join(project, 'docs', 'design.md'), '# Design\n');
    const id = await storage.createApproval('other', 'docs/design.md', 'spec', 'demo');
    expect(await status()).toBe('draft');
    await storage.updateApproval(id, 'approved', 'ok');
    expect(await status()).toBe('draft');
  });

  it('works for approvals that have no snapshot', async () => {
    const dir = join(project, '.spec-workflow', 'approvals', 'demo');
    await fs.mkdir(dir, { recursive: true });
    const now = new Date(Date.now() + 1000).toISOString();
    await fs.writeFile(join(dir, 'a.json'), JSON.stringify({ id: 'a', title: 'a', filePath: `specs\\demo\\design.md`, status: 'approved', createdAt: now, respondedAt: now }));
    expect(await status()).toBe('approved');
  });
});

describe('damaged approval files', () => {
  it('do not hide the others', async () => {
    const id = await request('design');
    const dir = join(project, '.spec-workflow', 'approvals', 'demo');
    for (const [name, content] of [['half', '{"id":"ha'], ['null', 'null'], ['list', '[]'], ['empty', '']]) {
      await fs.writeFile(join(dir, `${name}.json`), content);
    }
    expect((await storage.getAllPendingApprovals()).map(approval => approval.id)).toEqual([id]);
    expect(await status()).toBe('in-review');
    await expect(storage.updateApproval('half', 'approved', 'ok')).rejects.toThrow();
  });

  it('are not caused by decisions taken at the same time', async () => {
    const ids = await Promise.all([request('design'), request('design'), request('design')]);
    await Promise.all(ids.map(id => storage.updateApproval(id, 'approved', 'ok')));
    expect((await storage.getAllApprovals()).map(approval => approval.status)).toEqual(['approved', 'approved', 'approved']);
    expect((await storage.getSnapshots(ids[0])).map(snapshot => snapshot.version)).toEqual([1, 2, 3, 4]);
  });
});
