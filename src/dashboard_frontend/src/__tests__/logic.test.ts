import { removeLinks } from '../markdown/Mermaid';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { specSteps } from '../api/phases';
import type { Approval, SpecSummary } from '../api/types';
import { buildRows, countChanges, foldRows } from '../diff/model';
import { currentUrl } from '../lib/legacyUrl';
import { relativeTime } from '../lib/time';
import { takeNew, taskEvents, type InboxItem } from '../notifications/inbox-items';
import { lastDifferent } from '../pages/review/versions';

afterEach(() => vi.unstubAllGlobals());

describe('currentUrl', () => {
  it.each([
    ['/', '', '#/approvals?id=a_1', '/reviews/a_1'],
    ['/', '', '#/tasks?spec=x', '/tasks?spec=x'],
    ['/', '', '#/specs/view?name=x&doc=design', '/specs/x/design'],
    ['/approvals', '?id=a_1', '', '/reviews/a_1'],
    ['/approvals', '', '', '/reviews'],
  ])('%s%s%s goes to %s', (path, search, hash, expected) => expect(currentUrl(path, search, hash)).toBe(expected));

  it('leaves current addresses alone', () => {
    expect(currentUrl('/logs', '?spec=x&task=1', '')).toBeNull();
    expect(currentUrl('/', '', '#section')).toBeNull();
  });
});

describe('specSteps', () => {
  const spec: SpecSummary = { name: 'a', displayName: 'A', phases: { requirements: { exists: true }, design: { exists: true } } };
  const approval: Approval = { id: '1', title: '', status: 'pending', filePath: '.spec-workflow/specs/a/design.md' };

  it('never claims an approval the server did not report', () => {
    expect(specSteps(spec, [approval]).map((s) => s.status)).toEqual(['written', 'in-review', 'missing', 'missing']);
  });
  it('uses the status from the server', () => {
    const steps = specSteps({ ...spec, phases: { requirements: { exists: true, status: 'approved' } }, taskProgress: { total: 4, completed: 4 } }, []);
    expect(steps[0]!.status).toBe('approved');
    expect(steps[3]!.status).toBe('completed');
  });
});

describe('diff', () => {
  it('pairs changed lines and marks the changed words', () => {
    const rows = buildRows('a\nshow it quickly\nz\n', 'a\nshow it within 500 ms\nz\n');
    expect(countChanges(rows)).toEqual({ added: 1, removed: 1 });
    expect(rows[1]!.old!.pieces.filter((p) => p.changed).map((p) => p.text)).toEqual(['quickly']);
    expect(rows[2]).toMatchObject({ type: 'same', old: { line: 3 }, new: { line: 3 } });
  });
  it('folds long unchanged parts', () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
    const blocks = foldRows(buildRows(before, before.replace('line 15', 'other')));
    expect(blocks.map((b) => [b.kind, b.rows.length])).toEqual([['fold', 12], ['rows', 7], ['fold', 11]]);
  });
});

describe('notifications', () => {
  const base = { projectId: 'p', spec: 's', specTitle: 'S', now: 'now' };
  const item = (key: string) => ({ key }) as InboxItem;

  it('reports the same event only once, also after a reload', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(takeNew([item('a'), item('b')])).toHaveLength(2);
    expect(takeNew([item('a'), item('c')]).map((i) => i.key)).toEqual(['c']);
  });
  it('describes task changes', () => {
    const before = { completed: 1, total: 3, inProgress: null };
    const texts = (after: typeof before | { completed: number; total: number; inProgress: string }) =>
      taskEvents({ ...base, before, after }).map((e) => e.text);
    expect(texts({ completed: 2, total: 3, inProgress: '3' })).toEqual(['taskDone', 'taskStarted']);
    expect(texts({ completed: 3, total: 3, inProgress: null })).toEqual(['specDone']);
    expect(texts(before)).toEqual([]);
  });
});

describe('links in diagrams', () => {
  it('are taken out of the elements that are on the page', () => {
    const link = (children: string[]) => ({ childNodes: children, replaceWith: vi.fn() });
    const links = [link(['shape', 'label']), link([])];
    const root = { querySelectorAll: vi.fn(() => links) };
    removeLinks(root as unknown as ParentNode);
    expect(root.querySelectorAll).toHaveBeenCalledWith('a');
    expect(links.map((l) => l.replaceWith.mock.calls)).toEqual([[['shape', 'label']], [[]]]);
  });
});

describe('small helpers', () => {
  it('compares with the version the reader saw last', () => {
    const versions = [{ version: 1, content: 'old' }, { version: 2, content: 'new' }] as Parameters<typeof lastDifferent>[0];
    expect(lastDifferent(versions, 'new')?.version).toBe(1);
    expect(lastDifferent(versions.slice(1), 'new')).toBeUndefined();
  });
  it('formats time in the chosen language', () => {
    const now = Date.parse('2026-01-02T12:00:00Z');
    expect(relativeTime('2026-01-02T10:00:00Z', 'en', now)).toBe('2 hours ago');
    expect(relativeTime('2026-01-02T10:00:00Z', 'de', now)).toBe('vor 2 Stunden');
  });
});
