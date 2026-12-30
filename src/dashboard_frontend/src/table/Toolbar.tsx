import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AdjustmentsHorizontalIcon, FunnelIcon } from '@heroicons/react/24/outline';
import { XMarkIcon } from '@heroicons/react/16/solid';
import { Button } from '../ui/Button';
import { Checkbox, SearchInput } from '../ui/Field';
import { IconButton } from '../ui/IconButton';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Popover } from '../ui/Popover';
import type { Table } from './useTable';

const option = 'flex min-h-8 items-center gap-2.5 rounded-control px-2 hover:bg-hover';

function FilterMenu<T>({ table, index }: { table: Table<T>; index: number }) {
  const { filter, values } = table.active[index]!;
  return (
    <Popover
      label={filter.label}
      className="min-w-52 p-1"
      trigger={(props) => (
        <Button {...props} icon={<FunnelIcon className="size-3.5" />}>
          {filter.label}
        </Button>
      )}
    >
      {filter.options.map((o) => (
        <label key={o.value} className={option}>
          <Checkbox
            checked={values.includes(o.value)}
            onChange={(e) => table.setFilter(filter.id, e.target.checked ? [...values, o.value] : values.filter((v) => v !== o.value))}
          />
          {o.label}
        </label>
      ))}
    </Popover>
  );
}

function DisplayMenu<T>({ table }: { table: Table<T> }) {
  const { t } = useTranslation();
  return (
    <Popover
      label={t('table.display')}
      placement="bottom-end"
      className="min-w-52 p-1"
      trigger={(props) => (
        <IconButton {...props} label={t('table.display')}>
          <AdjustmentsHorizontalIcon />
        </IconButton>
      )}
    >
      <label className={option}>
        <Checkbox checked={table.compact} onChange={(e) => table.setCompact(e.target.checked)} />
        {t('table.compact')}
      </label>
      <p className="mt-1 border-t border-line px-2 pt-2 pb-1 text-xs text-ink-3">{t('table.columns')}</p>
      {table.allColumns
        .filter((c) => c.optional)
        .map((c) => (
          <label key={c.id} className={option}>
            <Checkbox
              checked={!table.hidden.includes(c.id)}
              onChange={(e) => table.setHidden(e.target.checked ? table.hidden.filter((id) => id !== c.id) : [...table.hidden, c.id])}
            />
            {c.header}
          </label>
        ))}
    </Popover>
  );
}

/** Search, filters, chips, result count and display options. The same on every page. */
export function Toolbar<T>({ table, searchLabel, children }: { table: Table<T>; searchLabel: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const chips = table.active.flatMap(({ filter, values }) =>
    values.map((value) => ({ filter, value, values, label: filter.options.find((o) => o.value === value)?.label ?? value })),
  );
  return (
    <div className="@container mb-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={table.query}
          onChange={(e) => table.setQuery(e.target.value)}
          // Gives way before the row breaks, so a side panel does not push the table down
          className="min-w-32 max-w-64 grow-[99] basis-32 max-sm:max-w-none max-sm:basis-full"
        />
        {table.active.map(({ filter }, i) => (
          <FilterMenu key={filter.id} table={table} index={i} />
        ))}
        {children}
        <span className="flex-1" />
        <span role="status" className="tabular text-xs text-ink-3 md:@max-[42rem]:sr-only">
          {table.filtered ? t('table.found', { count: table.found.length, total: table.total }) : t('table.total', { count: table.total })}
        </span>
        <DisplayMenu table={table} />
      </div>
      {chips.length > 0 && (
        <ul className="flex flex-wrap items-center gap-1.5">
          {chips.map(({ filter, value, values, label }) => (
            <li key={filter.id + value} className="flex h-6 max-w-full min-w-0 items-center rounded-[4px] border border-line bg-paper ps-2 text-xs">
              <span className="text-ink-3">{filter.label}:</span>
              <span title={label} className="ms-1 truncate">{label}</span>
              <button
                type="button"
                aria-label={t('table.removeFilter', { name: label })}
                onClick={() => table.setFilter(filter.id, values.filter((v) => v !== value))}
                className="grid h-full w-6 shrink-0 place-items-center text-ink-3 hover:text-ink"
              >
                <XMarkIcon className="size-3.5" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={table.clear} className="h-6 px-1 text-xs text-ink-3 hover:text-ink">
              {t('table.clear')}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

export function Pager<T>({ table }: { table: Table<T> }) {
  const { t } = useTranslation();
  if (table.pages < 2) return null;
  const from = (table.page - 1) * table.pageSize + 1;
  return (
    <nav aria-label={t('table.pages')} className="flex items-center justify-end gap-2 border-t border-line px-2 py-1 text-xs text-ink-3">
      <span className="tabular">{t('table.range', { from, to: from + table.rows.length - 1, total: table.found.length })}</span>
      <IconButton label={t('table.previous')} disabled={table.page === 1} onClick={() => table.setPage(table.page - 1)}>
        <ChevronLeftIcon className="rtl:rotate-180" />
      </IconButton>
      <IconButton label={t('table.next')} disabled={table.page === table.pages} onClick={() => table.setPage(table.page + 1)}>
        <ChevronRightIcon className="rtl:rotate-180" />
      </IconButton>
    </nav>
  );
}

export function NoResults<T>({ table }: { table: Table<T> }) {
  const { t } = useTranslation();
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-medium">{t('table.noResults')}</p>
      <Button className="mt-3" onClick={table.clear}>
        {t('table.clear')}
      </Button>
    </div>
  );
}

export function BulkBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  if (!count) return null;
  return (
    <div role="group" aria-label={t('table.bulk')} className="mb-3 flex flex-wrap items-center gap-2 rounded-panel border border-line bg-raised px-3 py-1.5">
      <span role="status" className="tabular font-medium">
        {t('table.selected', { count })}
      </span>
      <button type="button" onClick={onClear} className="text-xs text-ink-3 hover:text-ink">
        {t('table.clearSelection')}
      </button>
      <span className="flex-1" />
      {children}
    </div>
  );
}
