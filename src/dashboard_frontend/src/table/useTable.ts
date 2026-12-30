import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { readStored, useStoredState, writeStored } from '../lib/useStoredState';

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable. */
  sort?: (row: T) => string | number;
  align?: 'end';
  className?: string;
  /** Shown on phones. Everything else is hidden there. */
  phone?: boolean;
  /** The table width a column needs. `short` stands in for the `widest` ones when those are gone. */
  room?: 'widest' | 'wide' | 'medium' | 'short';
  /** People can hide it. `hidden` starts it hidden. */
  optional?: boolean | 'hidden';
}

export interface Filter<T> {
  id: string;
  label: string;
  options: { value: string; label: string }[];
  /** A row can match several options. */
  value: (row: T) => string | string[] | undefined;
}

interface Options<T> {
  /** Names the stored choices of this table. */
  name: string;
  /** The project the rows belong to. A filter, such as one for a spec, means nothing in another project. */
  projectId?: string;
  rows: T[];
  rowId: (row: T) => string;
  columns: Column<T>[];
  filters?: Filter<T>[];
  search?: (row: T) => string;
  defaultSort: string;
  pageSize?: number;
}

const compare = (a: string | number, b: string | number) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true });

/** Search, filters, sort and page of one table. They live in the URL, and the last choice is remembered. */
export function useTable<T>({ name, projectId, rows, rowId, columns, filters = [], search, defaultSort, pageSize = 50 }: Options<T>) {
  const [params, setParams] = useSearchParams();
  const [hidden, setHidden] = useStoredState<string[]>(`swm:${name}:hidden`, columns.filter((c) => c.optional === 'hidden').map((c) => c.id));
  const [compact, setCompact] = useStoredState('swm:compact', false);
  const viewKey = projectId ? `swm:${projectId}:${name}:view` : `swm:${name}:view`;
  const own = useMemo(() => new Set(['q', 'sort', 'page', ...filters.map((f) => f.id)]), [filters]);

  // A plain link to the page brings back the last view. A link with choices in it wins.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const stored = readStored(viewKey, '');
    if (stored && ![...params.keys()].some((key) => own.has(key))) {
      setParams((prev) => new URLSearchParams([...prev, ...new URLSearchParams(stored)]), { replace: true });
    }
  }, [viewKey, own, params, setParams]);

  const change = useCallback(
    (values: Record<string, string | null>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!('page' in values)) next.delete('page');
          for (const [key, value] of Object.entries(values)) value ? next.set(key, value) : next.delete(key);
          const kept = [...next].filter(([key]) => own.has(key) && key !== 'page' && key !== 'q');
          writeStored(viewKey, new URLSearchParams(kept).toString());
          return next;
        },
        { replace: true },
      ),
    [viewKey, own, setParams],
  );

  const query = params.get('q') ?? '';
  const sort = params.get('sort') ?? defaultSort;
  const chosen = (id: string) => params.get(id)?.split(',').filter(Boolean) ?? [];
  const active = filters.map((filter) => ({ filter, values: chosen(filter.id) }));

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const sortId = sort.replace(/^-/, '');
    const by = columns.find((c) => c.id === sortId)?.sort;
    const list = rows.filter(
      (row) =>
        active.every(({ filter, values }) => !values.length || [filter.value(row) ?? ''].flat().some((value) => values.includes(value))) &&
        (!words.length || words.every((word) => (search?.(row) ?? '').toLowerCase().includes(word))),
    );
    if (by) list.sort((a, b) => compare(by(a), by(b)) * (sort.startsWith('-') ? -1 : 1));
    return list;
    // `active` is derived from params and filters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns, filters, search, query, sort, params]);

  const pages = Math.max(1, Math.ceil(found.length / pageSize));
  const page = Math.min(pages, Math.max(1, Number(params.get('page')) || 1));
  return {
    query,
    sort,
    active,
    found,
    page,
    pages,
    pageSize,
    rowId,
    hidden,
    setHidden,
    compact,
    setCompact,
    columns: columns.filter((c) => !hidden.includes(c.id)),
    allColumns: columns,
    total: rows.length,
    rows: found.slice((page - 1) * pageSize, page * pageSize),
    filtered: Boolean(query) || active.some(({ values }) => values.length),
    setQuery: (q: string) => change({ q }),
    setPage: (next: number) => change({ page: next > 1 ? String(next) : null }),
    setSort: (id: string) => change({ sort: sort === id ? `-${id}` : id }),
    setFilter: (id: string, values: string[]) => change({ [id]: values.join(',') || null }),
    clear: () => change(Object.fromEntries(['q', ...filters.map((f) => f.id)].map((key) => [key, null]))),
  };
}

export type Table<T> = ReturnType<typeof useTable<T>>;
