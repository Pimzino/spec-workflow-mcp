import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LogOutputChannel, Memento } from 'vscode';
import { Session } from '../src/host/session';
import { findWatched } from '../src/host/watched';

const editor = vi.hoisted(() => ({ root: '', setting: '' }));
vi.mock('vscode', () => {
  class EventEmitter {
    private listeners: ((value: unknown) => void)[] = [];
    event = (listener: (value: unknown) => void) => void this.listeners.push(listener);
    fire = (value: unknown) => this.listeners.forEach((listener) => listener(value));
    dispose() {}
  }
  const off = () => ({ dispose() {} });
  const file = (fsPath: string) => ({ fsPath });
  return {
    EventEmitter,
    Uri: { file },
    RelativePattern: class {},
    env: { language: 'en' },
    window: { showErrorMessage: () => Promise.resolve(undefined) },
    workspace: {
      get workspaceFolders() {
        return [{ uri: file(editor.root) }];
      },
      getWorkspaceFolder: () => undefined,
      getConfiguration: () => ({ get: (name: string, fallback: string) => (name === 'workflowRoot' ? editor.setting : fallback) }),
      onDidChangeWorkspaceFolders: off,
      onDidChangeConfiguration: off,
      createFileSystemWatcher: () => ({ dispose() {}, onDidCreate: off, onDidChange: off, onDidDelete: off }),
    },
  };
});

let root: string;
const review = async (folder: string, id: string) => {
  const approvals = join(root, folder, '.spec-workflow/approvals/s');
  await mkdir(approvals, { recursive: true });
  await writeFile(join(approvals, `${id}.json`), JSON.stringify({ id, title: id, filePath: 'x.md', type: 'document', status: 'pending', createdAt: '2026-01-01T00:00:00Z', category: 'spec', categoryName: 's' }));
};
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'swm-session-')));
  Object.assign(editor, { root, setting: 'one' });
});
afterEach(() => rm(root, { recursive: true, force: true }));

it('reports nothing as new when the folder changes, also during a read', async () => {
  await review('one', 'a');
  await review('two', 'b');
  const session = new Session({ get: (_: string, fallback: unknown) => fallback } as Memento, { error: vi.fn() } as unknown as LogOutputChannel);
  const seen: [string[] | undefined, string[]][] = [];
  session.onDidChange(({ before, now }) => seen.push([before?.reviews.map(({ id }) => id), now.reviews.map(({ id }) => id)]));
  await session.open();
  expect(seen).toEqual([[undefined, ['a']]]);

  editor.setting = 'two';
  const running = session.refresh();
  await session.open();
  await running;
  await session.refresh();
  // Compared are only two reads of the same folder
  expect(seen.filter(([before, now]) => before?.length && before[0] !== now[0])).toEqual([]);
  expect(seen.filter(([before, now]) => before?.length === 0 && now.length > 0)).toEqual([]);
  await review('two', 'c');
  await session.refresh();
  expect(seen.at(-1)).toEqual([['b'], ['b', 'c']]);
  session.dispose();
});

it('watches only the folders it reads', async () => {
  const [plain, linked, shared] = [join(root, 'plain'), join(root, 'linked'), join(root, 'shared')];
  await mkdir(join(plain, '.spec-workflow'), { recursive: true });
  expect(await findWatched(plain, true)).toEqual([{ base: plain, glob: '.spec-workflow/**' }]);
  expect(await findWatched(plain, false)).toEqual([{ base: join(plain, '.spec-workflow'), glob: '**' }]);

  await mkdir(linked);
  await mkdir(join(shared, 'specs'), { recursive: true });
  await symlink(shared, join(linked, '.spec-workflow'), 'junction');
  // This one leads elsewhere
  await symlink(plain, join(shared, 'steering'), 'junction');
  const inside = ['specs', 'archive', 'approvals'].map((name) => ({ base: join(shared, name), glob: '**' }));
  expect(await findWatched(linked, false)).toEqual(inside);
  expect(await findWatched(linked, true)).toEqual([{ base: linked, glob: '.spec-workflow/**' }, ...inside]);
});
