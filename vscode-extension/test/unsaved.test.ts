import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '../src/host/project';
import { decide } from '../src/host/reviews';
import type { Session } from '../src/host/session';

const editor = vi.hoisted(() => ({ path: '', text: '', isDirty: true, save: vi.fn(), ask: vi.fn(), warn: vi.fn() }));
vi.mock('vscode', () => {
  const document = {
    get uri() {
      return { scheme: 'file', fsPath: editor.path };
    },
    get isDirty() {
      return editor.isDirty;
    },
    getText: () => editor.text,
    save: () => editor.save(),
  };
  return {
    TabInputCustom: class {},
    window: {
      tabGroups: { all: [] },
      showWarningMessage: (text: string, ...rest: unknown[]) => (typeof rest[0] === 'object' ? editor.ask(text, ...rest) : editor.warn(text)),
      showInformationMessage: () => Promise.resolve(undefined),
    },
    workspace: { textDocuments: [document], asRelativePath: (path: string) => path.split('/').at(-1) },
  };
});

let root: string;
let isReachable: boolean;
const record = vi.fn();
const project = {
  getRequest: async () => ({
    id: 'a', title: 'Design', comments: [], version: editor.isDirty ? 'old' : 'new',
    document: isReachable ? { path: editor.path, content: editor.isDirty ? 'On disk' : editor.text, version: editor.isDirty ? 'old' : 'new' } : null,
  }),
  decide: record,
} as unknown as Project;
const session = {
  t: (key: string) => key,
  state: { reviews: [{ id: 'a' }] },
  run: (action: (project: Project) => Promise<unknown>) => action(project),
  refresh: async () => undefined,
  getNote: () => '',
  setNote: () => undefined,
} as unknown as Session;
const approve = (seen: string) => decide(session, ['a'], 'approve', { hasSeen: (_, content) => content === seen, open: async () => undefined });
const detail = () => (editor.ask.mock.calls[0]![1] as { detail: string }).detail;

beforeEach(async () => {
  vi.resetAllMocks();
  root = await realpath(await mkdtemp(join(tmpdir(), 'swm-unsaved-')));
  Object.assign(editor, { path: join(root, 'design.md'), text: 'Mine', isDirty: true });
  await writeFile(editor.path, 'On disk');
  isReachable = true;
  editor.save.mockImplementation(async () => {
    editor.isDirty = false;
    return true;
  });
  record.mockResolvedValue({ id: 'a', title: 'Design' });
});
afterEach(() => rm(root, { recursive: true, force: true }));

it('saves and approves the text the question was about, and names the file', async () => {
  editor.ask.mockResolvedValue('host.saveAndApprove');
  await approve('Mine');
  expect(detail()).toBe('host.unsavedOne\ndesign.md');
  expect(editor.save).toHaveBeenCalledOnce();
  expect(record).toHaveBeenCalledExactlyOnceWith('a', 'approve', 'new', '');
});

it('saves and records nothing when the text in the editor changed while the question was open', async () => {
  editor.ask.mockImplementation(async () => {
    editor.text = 'Mine, and something of an agent';
    return 'host.saveAndApprove';
  });
  await approve('Mine');
  expect(editor.save).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
  expect(editor.warn).toHaveBeenCalledExactlyOnceWith('review.changed (Design)');
});

it('writes nothing when the document cannot be reached any more', async () => {
  editor.ask.mockImplementation(async () => {
    isReachable = false;
    return 'host.saveAndApprove';
  });
  await approve('Mine');
  expect(editor.save).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
  expect(editor.warn).toHaveBeenCalledOnce();
});

it('says so when the open text was not on screen long enough to be read', async () => {
  editor.ask.mockResolvedValue(undefined);
  await approve('An older text');
  expect(detail()).toContain('host.unreadOne');
});
