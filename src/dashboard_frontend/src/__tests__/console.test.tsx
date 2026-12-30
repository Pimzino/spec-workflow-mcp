import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { currentDocument, specStatus, waitingReviews } from '../api/phases';
import type { Approval, SpecSummary } from '../api/types';
import { sentenceCase } from '../lib/text';
import { duration } from '../lib/time';
import { isNewer } from '../lib/version';
import { useTable, type Column, type Filter } from '../table/useTable';

describe('isNewer', () => {
  it.each([
    ['3.0.0', '2.9.9', true], ['2.10.0', '2.9.0', true], ['2.2.7', '2.2.7', false], ['2.2.6', '2.2.7', false],
    ['3.0.0', '3.0.0-beta.1', true], [null, '2.2.7', false], ['3.0.0', 'unknown', false],
  ])('%s over %s: %s', (latest, running, expected) => expect(isNewer(latest, running)).toBe(expected));
});

describe('spec summary', () => {
  const approved = { exists: true, status: 'approved' as const };
  const spec = (over: Partial<SpecSummary>): SpecSummary => ({ name: 'a', displayName: 'A', phases: { requirements: approved, design: approved, tasks: approved }, ...over });

  it('puts what stops a spec before what moves it', () => {
    expect(specStatus(spec({ taskProgress: { total: 4, completed: 1, blocked: 1 } }), [])).toBe('blocked');
    expect(specStatus(spec({ taskProgress: { total: 4, completed: 1 } }), [])).toBe('in-progress');
    expect(specStatus(spec({ taskProgress: { total: 4, completed: 4 } }), [])).toBe('completed');
    expect(specStatus(spec({ phases: { requirements: approved, design: { exists: true, status: 'in-review' } }, taskProgress: { total: 4, completed: 1, blocked: 1 } }), [])).toBe('in-review');
  });
  it('finds the document the work is at', () => {
    expect(currentDocument(spec({ phases: { requirements: approved, design: { exists: true, status: 'draft' } } }), [])).toBe('design');
    expect(currentDocument(spec({}), [])).toBe('tasks');
    expect(currentDocument(spec({ phases: {} }), [])).toBeNull();
  });
  it('sorts waiting reviews oldest first', () => {
    const a = (id: string, createdAt: string, status: Approval['status'] = 'pending'): Approval => ({ id, title: id, status, createdAt });
    expect(waitingReviews([a('new', '2026-02-01'), a('old', '2026-01-01'), a('done', '2025-01-01', 'approved')]).map((x) => x.id)).toEqual(['old', 'new']);
  });
});

describe('text', () => {
  it('writes folder names as a sentence', () => expect(sentenceCase('order-tracking_events')).toBe('Order tracking events'));
  it('tells how long something waits', () => {
    const now = Date.parse('2026-01-04T00:00:00Z');
    expect(duration('2026-01-01T00:00:00Z', 'en', now)).toBe('3 days');
    expect(duration('2026-01-03T23:59:50Z', 'en', now)).toBe('0 minutes');
  });
});

describe('useTable', () => {
  interface Row { id: string; size: number; kind: string }
  const rows: Row[] = [{ id: 'b', size: 2, kind: 'x' }, { id: 'a', size: 10, kind: 'y' }, { id: 'c', size: 1, kind: 'x' }];
  const columns: Column<Row>[] = [{ id: 'id', header: 'Id', cell: (r) => r.id, sort: (r) => r.id }, { id: 'size', header: 'Size', cell: (r) => r.size, sort: (r) => r.size }];
  const filters: Filter<Row>[] = [{ id: 'kind', label: 'Kind', value: (r) => r.kind, options: [] }];

  function read(url: string, pageSize?: number) {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
    let result = '';
    function Probe() {
      const table = useTable({ name: 't', rows, rowId: (r) => r.id, columns, filters, search: (r) => r.id, defaultSort: 'id', pageSize });
      result = `${table.rows.map((r) => r.id).join('')} ${table.found.length}/${table.total} ${table.page}/${table.pages}`;
      return null;
    }
    renderToStaticMarkup(<MemoryRouter initialEntries={[url]}><Probe /></MemoryRouter>);
    vi.unstubAllGlobals();
    return result;
  }

  it('reads sort, filter, search and page from the URL', () => {
    expect(read('/')).toBe('abc 3/3 1/1');
    expect(read('/?sort=-size')).toBe('abc 3/3 1/1');
    expect(read('/?sort=size')).toBe('cba 3/3 1/1');
    expect(read('/?kind=x&sort=-id')).toBe('cb 2/3 1/1');
    expect(read('/?q=A')).toBe('a 1/3 1/1');
    expect(read('/?page=2', 2)).toBe('c 3/3 2/2');
  });
  it('ignores a page that does not exist', () => expect(read('/?page=9', 2)).toBe('c 3/3 2/2'));
});
