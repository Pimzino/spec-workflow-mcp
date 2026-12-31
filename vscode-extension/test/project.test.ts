import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DocumentChanged, Project, resolveFolder } from '../src/host/project';
import type { Decision } from '../src/shared/protocol';

let root: string;
let folder: string;
let project: Project;

const write = async (file: string, content: string) => {
  const path = join(folder, '.spec-workflow', ...file.split('/'));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
};
const read = (file: string) => readFile(join(folder, '.spec-workflow', ...file.split('/')), 'utf8');
const approval = async (id: string, group: string, file: string, more: object = {}) =>
  write(
    `approvals/${group}/${id}.json`,
    JSON.stringify({ id, title: `Review ${id}`, filePath: `.spec-workflow/${file}`, type: 'document', status: 'pending', createdAt: `2026-01-0${id.at(-1)}T00:00:00Z`, category: group === 'steering' ? 'steering' : 'spec', categoryName: group, ...more }),
  );
const stored = async (id: string, group = 'shop-cart') => JSON.parse(await read(`approvals/${group}/${id}.json`));

const decide = async (id: string, decision: Decision, note?: string) => project.decide(id, decision, (await project.getRequest(id)).version, note);

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'swm-ext-')));
  folder = join(root, 'project');
  await write('specs/shop-cart/requirements.md', '# Requirements\n\nThe cart keeps its items.\n');
  await write('specs/shop-cart/tasks.md', '# Tasks\n\n- [x] 1. Add the table\n- [-] 2. Add the form\n  - _Prompt: Role: Developer | Task: Add the form_\n- [ ] 3. Test it\n');
  await write('steering/product.md', '# Product\n');
  await approval('r2', 'shop-cart', 'specs/shop-cart/tasks.md');
  await approval('r1', 'shop-cart', 'specs/shop-cart/requirements.md');
  await approval('r3', 'steering', 'steering/product.md');
  project = new Project(folder);
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('the folder setting', () => {
  const workspace = join('/', 'work', 'app');
  it('uses the workspace folder when it is empty', () => expect(resolveFolder(' ', workspace)).toBe(workspace));
  it('accepts an absolute and a relative path', () => {
    expect(resolveFolder(join('/', 'shared'), workspace)).toMatch(/shared$/);
    expect(resolveFolder('..', workspace)).toMatch(/work$/);
  });
  it('accepts the path of .spec-workflow itself, which the old description asked for', () => expect(resolveFolder(join('/', 'shared', '.spec-workflow'), workspace)).toMatch(/shared$/));
  it('has nothing to show without a folder', () => {
    expect(resolveFolder('', undefined)).toBeNull();
    expect(resolveFolder('docs', undefined)).toBeNull();
  });
});

describe('what the view shows', () => {
  it('lists specs, reviews oldest first and steering documents', async () => {
    const state = await project.getState({ name: 'shop-cart', archived: false });
    expect(state.specs).toMatchObject([{ name: 'shop-cart', displayName: 'Shop cart', taskProgress: { completed: 1, total: 3 }, phases: { requirements: { status: 'in-review' }, design: { status: 'missing' } } }]);
    expect(state.reviews.map(({ id, kind }) => [id, kind])).toEqual([['r1', 'requirements'], ['r2', 'tasks'], ['r3', 'steering']]);
    expect(state.steering.map(({ name, status }) => [name, status])).toEqual([['product', 'in-review'], ['tech', 'missing'], ['structure', 'missing']]);
    expect(state.selected?.tasks.map((task) => task.status)).toEqual(['completed', 'in-progress', 'pending']);
  });

  it('says so when there is no .spec-workflow, and does not create one', async () => {
    const empty = join(root, 'empty');
    await mkdir(empty);
    expect((await new Project(empty).getState(null)).folder).toEqual({ path: empty, custom: false, isOpen: true, found: false });
    await expect(stat(join(empty, '.spec-workflow'))).rejects.toThrow();
  });

  it('skips broken files', async () => {
    await write('approvals/shop-cart/broken.json', '{ not json');
    await write('approvals/shop-cart/list.json', '[]');
    expect((await project.getState(null)).reviews).toHaveLength(3);
  });

  it('forgets a selected spec that is gone', async () => {
    expect((await project.getState({ name: 'gone', archived: false })).selected).toBeNull();
  });

  it('reads the logs of the selected spec', async () => {
    await write('specs/shop-cart/Implementation Logs/task-1.md', '# Implementation Log: Task 1\n\n**Summary:** Added the table\n\n**Timestamp:** 2026-01-05T00:00:00Z\n**Log ID:** abc\n\n## Statistics\n\n- **Lines Added:** +12\n- **Lines Removed:** -3\n- **Files Changed:** 2\n\n## Files Created\n- src/table.ts\n');
    const { selected } = await project.getState({ name: 'shop-cart', archived: false });
    expect(selected?.logs).toMatchObject([{ taskId: '1', summary: 'Added the table', filesCreated: ['src/table.ts'], statistics: { linesAdded: 12, linesRemoved: 3 } }]);
  });
});

describe('discoveries', () => {
  const file = (spec: string, id: string) => `specs/${spec}/Implementation Logs/task-${id}.md`;
  const found = (number: number, decision = '') => `#### ${number}. Found ${number}\n- **Affects:** Design\n- **Evidence:** a.ts:${number}\n- **Proposal:** Change it\n${decision}\n`;
  const log = (id: string, ...discoveries: string[]) =>
    `# Implementation Log: Task 1\n\n**Summary:** Work ${id}\n\n**Timestamp:** 2026-01-05T00:00:00Z\n**Log ID:** ${id}\n\n---\n\n## Statistics\n\n- **Lines Added:** +12\n- **Lines Removed:** -3\n- **Files Changed:** 2\n- **Net Change:** 9\n\n## Discoveries\n\n${discoveries.join('')}## Files Created\n- src/table.ts\n`;
  const seen = (number: number) => ({ summary: `Found ${number}`, affects: 'Design', evidence: `a.ts:${number}`, proposal: 'Change it' });
  const decided = '- **Decision:** detail\n- **Decided:** 2026-01-06T00:00:00.000Z\n';

  it('counts the new ones of every active spec, also of those that are not selected', async () => {
    await write(file('shop-cart', 'a'), log('a', found(1), found(2, decided)));
    await write(file('shop-cart', 'b'), log('b', found(1)));
    await write(file('gift-cards', 'c'), log('c', found(1), found(2)));
    await write('specs/no-logs/requirements.md', '# x\n');
    await write('archive/specs/old/Implementation Logs/task-d.md', log('d', found(1)));
    const { specs, selected } = await project.getState({ name: 'shop-cart', archived: false });
    expect(Object.fromEntries(specs.map((spec) => [spec.name, spec.newDiscoveries]))).toEqual({ 'shop-cart': 2, 'gift-cards': 2, 'no-logs': 0 });
    expect(selected?.logs.find(({ id }) => id === 'a')?.discoveries).toMatchObject([{ id: '1', evidence: 'a.ts:1' }, { id: '2', decision: 'detail' }]);
  });

  it('saves a decision in the form of the dashboard, changes it, and leaves the rest of the file alone', async () => {
    const before = log('a', found(1), found(2));
    await write(file('shop-cart', 'a'), before);
    await project.decideDiscovery('shop-cart', 'a', '2', 'plan-change', seen(2));
    expect(await read(file('shop-cart', 'a'))).toMatch(/#### 2\. Found 2\n(?:- .*\n){3}- \*\*Decision:\*\* plan-change\n- \*\*Decided:\*\* \d{4}-\d\d-\d\dT[\d:.]+Z\n/);
    await project.decideDiscovery('shop-cart', 'a', '2', 'not-right', seen(2));
    const after = await read(file('shop-cart', 'a'));
    expect(after.match(/\*\*Decision:\*\* .*/g)).toEqual(['**Decision:** not-right']);
    expect(after.replace(/- \*\*Deci(?:sion|ded):\*\* .*\n/g, '')).toBe(before);
    expect(await read('specs/shop-cart/requirements.md')).toBe('# Requirements\n\nThe cart keeps its items.\n');
  });

  it('keeps both of two decisions at the same moment', async () => {
    await write(file('shop-cart', 'a'), log('a', found(1), found(2)));
    await Promise.all([project.decideDiscovery('shop-cart', 'a', '1', 'detail', seen(1)), new Project(folder).decideDiscovery('shop-cart', 'a', '2', 'plan-change', seen(2))]);
    const { selected } = await project.getState({ name: 'shop-cart', archived: false });
    expect(selected?.logs[0]?.discoveries?.map(({ decision }) => decision)).toEqual(['detail', 'plan-change']);
  });

  it('saves nothing when the text is not the one the person read', async () => {
    await write(file('shop-cart', 'a'), log('a', found(1)));
    await expect(project.decideDiscovery('shop-cart', 'a', '1', 'detail', seen(2))).rejects.toMatchObject({ statusCode: 412 });
    expect(await read(file('shop-cart', 'a'))).toBe(log('a', found(1)));
  });

  it.each([
    ['a decision', file('shop-cart', 'a'), () => project.decideDiscovery('shop-cart', 'a', '1', 'detail', seen(1))],
    ['the status of a task', 'specs/shop-cart/tasks.md', () => project.setTaskStatus('shop-cart', '3', 'completed')],
  ])('waits with %s while the dashboard writes the file', async (_, path, save) => {
    await write(file('shop-cart', 'a'), log('a', found(1)));
    const before = await read(path);
    await write(`${path}.lock`, 'the dashboard');
    const saved = save();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await read(path)).toBe(before);
    await rm(join(folder, '.spec-workflow', `${path}.lock`));
    await saved;
    expect(await read(path)).not.toBe(before);
  });

  it.skipIf(process.platform === 'win32')('still lists everything when the name of one spec is not allowed', async () => {
    await write(file('shop-cart', 'a'), log('a', found(1)));
    await write('specs/bad\\name/requirements.md', '# x\n');
    const { specs, reviews } = await project.getState({ name: 'bad\\name', archived: false });
    expect(Object.fromEntries(specs.map((spec) => [spec.name, spec.newDiscoveries]))).toEqual({ 'shop-cart': 1, 'bad\\name': 0 });
    expect(reviews).toHaveLength(3);
  });

  it('refuses what is not there, and names that lead elsewhere', async () => {
    await write(file('shop-cart', 'a'), log('a', found(1)));
    await expect(project.decideDiscovery('shop-cart', 'a', '9', 'detail', seen(9))).rejects.toThrow('Discovery not found');
    await expect(project.decideDiscovery('shop-cart', 'gone', '1', 'detail', seen(1))).rejects.toThrow('Implementation log not found');
    expect(() => project.decideDiscovery('../archive', 'a', '1', 'detail', seen(1))).toThrow('path traversal');
    expect(await read(file('shop-cart', 'a'))).toBe(log('a', found(1)));
  });
});

describe('decisions', () => {
  it('approves, keeps a snapshot and can be undone', async () => {
    const decided = await decide('r1', 'approve');
    expect(await stored('r1')).toMatchObject({ status: 'approved', response: 'Approved in VS Code' });
    expect(JSON.parse(await read('approvals/shop-cart/.snapshots/requirements.md/metadata.json')).snapshots).toMatchObject([{ trigger: 'approved' }]);
    expect((await project.getState(null)).specs[0]?.phases?.requirements?.status).toBe('approved');
    await project.undo(decided);
    expect(await stored('r1')).toMatchObject({ status: 'pending' });
    expect((await project.getState(null)).specs[0]?.phases?.requirements?.status).toBe('in-review');
  });

  it('sends comments in the form that agents read', async () => {
    await project.changeComments('r1', () => [{ id: 'a', type: 'selection', selectedText: 'keeps its items', comment: 'For how long?', timestamp: '2026-01-01T00:00:00Z' }]);
    await decide('r1', 'needs-revision', 'Name the limits');
    const saved = await stored('r1');
    expect(saved.comments).toMatchObject([{ type: 'general', comment: 'Name the limits' }, { type: 'selection', selectedText: 'keeps its items', comment: 'For how long?' }]);
    expect(saved.response).toContain('1. "keeps its items": For how long?');
    expect(JSON.parse(saved.annotations).comments).toHaveLength(2);
  });

  it('repairs comments of older versions, which agents could not read', async () => {
    await approval('r4', 'shop-cart', 'specs/shop-cart/requirements.md', { comments: [{ id: 'old', text: 'Too vague', startLine: 3, endLine: 3, selectedText: 'The cart', highlightColor: { bg: 'x' }, timestamp: '2026-01-01T00:00:00Z' }] });
    await decide('r4', 'needs-revision');
    expect((await stored('r4')).comments).toMatchObject([{ id: 'old', type: 'selection', comment: 'Too vague', lineNumber: 3 }]);
  });

  it('drops comments on approval and brings them back with undo', async () => {
    const comments = [{ id: 'a', type: 'general' as const, comment: 'Hm', timestamp: '' }];
    await project.changeComments('r1', () => comments);
    const decided = await decide('r1', 'approve');
    expect((await stored('r1')).comments).toEqual([]);
    await project.undo(decided);
    expect((await stored('r1')).comments).toEqual(comments);
  });

  it('refuses a decision about a text that is gone', async () => {
    const { version } = await project.getReview('r1');
    await write('specs/shop-cart/requirements.md', '# Something else');
    await expect(project.decide('r1', 'approve', version)).rejects.toThrow(DocumentChanged);
    expect((await stored('r1')).status).toBe('pending');
    await expect(stat(join(folder, '.spec-workflow/approvals/shop-cart/.snapshots'))).rejects.toThrow();
  });

  it('can reject a request without a document, and nothing else', async () => {
    await rm(join(folder, '.spec-workflow/specs/shop-cart/requirements.md'));
    await expect(decide('r1', 'approve')).rejects.toThrow('File not found');
    await decide('r1', 'reject', 'There is no document');
    expect((await stored('r1')).status).toBe('rejected');
  });

  it('stores the version of the text with every decision, and takes it back', async () => {
    // Not valid UTF-8: the version is about the bytes of the file, not about what an editor makes of them
    const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x23, 0x20, 0xff, 0x0d, 0x0a]);
    await writeFile(join(folder, '.spec-workflow/specs/shop-cart/requirements.md'), bytes);
    const documentVersion = createHash('sha256').update(bytes).digest('base64url');
    for (const decision of ['approve', 'reject', 'needs-revision'] as const) {
      const decided = await decide('r1', decision, 'Too long');
      expect(await stored('r1')).toMatchObject({ documentVersion });
      await project.undo(decided);
      expect(await stored('r1')).not.toHaveProperty('documentVersion');
    }
  });

  const document = () => join(folder, '.spec-workflow/specs/shop-cart/requirements.md');
  it.each([
    ['a folder', () => mkdir(document())],
    ...(process.platform === 'win32' ? [] : [['a pipe', async () => void execFileSync('mkfifo', [document()])] as const]),
  ] as const)('treats %s in its place as a missing document', async (_, put) => {
    await rm(document());
    await put();
    await expect(project.getReview('r1')).rejects.toThrow('File not found');
    await expect(project.documentPath({ name: 'shop-cart', archived: false }, 'requirements')).rejects.toThrow('Not a regular file');
    await expect(decide('r1', 'approve')).rejects.toThrow('File not found');
    await decide('r1', 'reject', 'There is no document');
    expect((await stored('r1')).status).toBe('rejected');
  });

  // An administrator can read every file
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('can reject a request whose document cannot be read, and nothing else', async () => {
    await chmod(document(), 0);
    await expect(decide('r1', 'approve')).rejects.toThrow('cannot be read');
    const { version } = await project.getRequest('r1');
    await chmod(document(), 0o644);
    await expect(project.decide('r1', 'approve', version)).rejects.toThrow(DocumentChanged);
    expect((await stored('r1')).status).toBe('pending');
    await chmod(document(), 0);
    await decide('r1', 'reject', 'I cannot read it');
    expect((await stored('r1')).status).toBe('rejected');
  });

  it('does not approve a document that appeared after the question', async () => {
    const text = await read('specs/shop-cart/requirements.md');
    await rm(document());
    const { version } = await project.getRequest('r1');
    await write('specs/shop-cart/requirements.md', text);
    await expect(project.decide('r1', 'approve', version)).rejects.toThrow(DocumentChanged);
    expect((await stored('r1')).status).toBe('pending');
  });

  it('keeps comments that another window added', async () => {
    const add = (id: string) => project.changeComments('r1', (current) => [...current, { id, type: 'general', comment: id, timestamp: '' }]);
    await Promise.all([add('a'), new Project(folder).changeComments('r1', (current) => [...current, { id: 'b', type: 'general', comment: 'b', timestamp: '' }]), add('c')]);
    expect((await stored('r1')).comments.map(({ id }: { id: string }) => id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('needs to know what should change', async () => {
    await expect(decide('r1', 'needs-revision')).rejects.toThrow('Write what should change');
    expect((await stored('r1')).status).toBe('pending');
  });

  it('does not change a decision that somebody else made', async () => {
    const mine = await decide('r1', 'reject', 'Wrong approach');
    await expect(decide('r1', 'approve')).rejects.toThrow('already has a decision');
    await expect(project.changeComments('r1', () => [])).rejects.toThrow('already has a decision');
    await approval('r1', 'shop-cart', 'specs/shop-cart/requirements.md', { status: 'approved', respondedAt: '2030-01-01T00:00:00Z' });
    await expect(project.undo(mine)).rejects.toThrow('changed since then');
    expect((await stored('r1')).status).toBe('approved');
  });
});

describe('tasks and archive', () => {
  it('changes one task and leaves the rest of the file alone', async () => {
    const before = await read('specs/shop-cart/tasks.md');
    await project.setTaskStatus('shop-cart', '3', 'blocked', 'Waiting for data');
    const after = await read('specs/shop-cart/tasks.md');
    expect(after).toContain('- [~] 3. Test it');
    expect(after).toContain('_Blocked: Waiting for data_');
    await project.setTaskStatus('shop-cart', '3', 'pending');
    expect(await read('specs/shop-cart/tasks.md')).toBe(before);
  });

  it('archives a spec with its reviews and restores both', async () => {
    expect(await project.archive('shop-cart')).toBe('shop-cart');
    const state = await project.getState(null);
    expect([state.specs.length, state.archived.length, state.reviews.length]).toEqual([0, 1, 1]);
    expect(await project.documentPath({ name: 'shop-cart', archived: true }, 'tasks')).toContain('archive');
    await project.restore('shop-cart');
    expect((await project.getState(null)).reviews).toHaveLength(3);
  });
});

describe('files outside the project', () => {
  const bad = ['..', '../..', '../../secret', 'a/b', 'a\\b', '', '.'];
  it.each(bad)('refuses the name "%s"', async (name) => {
    await expect(project.documentPath({ name, archived: false }, 'tasks')).rejects.toThrow();
    await expect((async () => project.archive(name))()).rejects.toThrow();
    await expect((async () => project.setTaskStatus(name, '1', 'completed'))()).rejects.toThrow();
    await expect((async () => decide(name, 'approve'))()).rejects.toThrow();
  });

  it('does not open a file that a review names outside the project', async () => {
    await writeFile(join(root, 'secret.md'), 'secret');
    await approval('r5', 'shop-cart', '../../secret.md');
    await approval('r6', 'shop-cart', 'x', { filePath: join(root, 'secret.md') });
    await expect(project.getReview('r5')).rejects.toThrow('File not found in project');
    await expect(project.getReview('r6')).rejects.toThrow('File not found in project');
  });

  it.skipIf(process.platform === 'win32')('does not follow links that lead out of the project', async () => {
    await writeFile(join(root, 'secret.md'), '- [ ] 1. secret');
    await rm(join(folder, '.spec-workflow/specs/shop-cart/tasks.md'));
    await symlink(join(root, 'secret.md'), join(folder, '.spec-workflow/specs/shop-cart/tasks.md'));
    await expect(project.documentPath({ name: 'shop-cart', archived: false }, 'tasks')).rejects.toThrow();
    expect((await project.getState({ name: 'shop-cart', archived: false })).selected?.tasks).toEqual([]);
    await expect(project.setTaskStatus('shop-cart', '1', 'completed')).rejects.toThrow();
    expect(await readFile(join(root, 'secret.md'), 'utf8')).toBe('- [ ] 1. secret');
  });
});
