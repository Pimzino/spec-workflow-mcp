import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ActivityEvent } from '../../api/types';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Column, type Filter } from '../../table/useTable';
import { StatusBadge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';
import { useDescribe } from './useActivity';

const TYPES: ActivityEvent['type'][] = ['task-logged', 'review-requested', 'review-decided', 'document-changed'];

/** Everything that happened, newest first. `ofSpec` leaves out what is the same in every row. */
export function ActivityTable({ events, ofSpec }: { events: ActivityEvent[]; ofSpec?: boolean }) {
  const { t } = useTranslation();
  const { projectId, specs } = useApi();
  const describe = useDescribe();
  const columns = useMemo<Column<ActivityEvent>[]>(
    () => [
      { id: 'at', header: t('activity.columns.time'), sort: (e) => e.at, cell: (e) => <Time at={e.at} absolute />, className: 'tabular whitespace-nowrap text-ink-2' },
      {
        id: 'event',
        header: t('activity.columns.event'),
        phone: true,
        sort: (e) => describe(e).title,
        cell: (e) => <StatusBadge plain status={describe(e).status} label={describe(e).title} />,
      },
      {
        id: 'subject',
        header: t('activity.columns.subject'),
        phone: true,
        className: FILL,
        sort: (e) => describe(e).subject,
        cell: (e) => <RowLink to={describe(e).href}>{ofSpec && e.type === 'task-logged' ? e.summary : describe(e).subject}</RowLink>,
      },
      ...(ofSpec
        ? []
        : [{ id: 'detail', room: 'wide' as const, header: t('activity.columns.detail'), optional: true, className: 'max-w-xs truncate text-ink-2', cell: (e: ActivityEvent) => (e.type === 'task-logged' ? e.summary : '') }]),
      {
        id: 'lines',
        header: t('activity.columns.lines'),
        align: 'end',
        optional: true,
        sort: (e) => (e.type === 'task-logged' ? e.linesAdded + e.linesRemoved : 0),
        className: 'tabular whitespace-nowrap',
        cell: (e) =>
          e.type === 'task-logged' && (
            <bdi dir="ltr">
              <span className="text-ok">+{e.linesAdded}</span> <span className="text-bad">−{e.linesRemoved}</span>
            </bdi>
          ),
      },
    ],
    [t, describe, ofSpec],
  );
  const filters = useMemo<Filter<ActivityEvent>[]>(
    () => [
      { id: 'type', label: t('activity.columns.event'), value: (e) => e.type, options: TYPES.map((value) => ({ value, label: t(`activity.types.${value}`) })) },
      ...(ofSpec ? [] : [{ id: 'spec', label: t('reviews.columns.spec'), value: (e: ActivityEvent) => e.specName, options: specs.map((s) => ({ value: s.name, label: s.displayName })) }]),
    ],
    [t, specs, ofSpec],
  );
  const table = useTable({
    name: ofSpec ? 'spec-history' : 'activity',
    projectId,
    rows: events,
    rowId: (e) => describe(e).key,
    columns,
    filters,
    search: (e) => `${describe(e).title} ${describe(e).subject} ${e.type === 'task-logged' ? e.summary : ''}`,
    defaultSort: '-at',
  });
  return (
    <>
      <Toolbar table={table} searchLabel={t('activity.search')} />
      <DataTable
        label={t('nav.activity')}
        columns={table.columns}
        rows={table.rows}
        rowId={table.rowId}
        rowHref={(e) => describe(e).href}
        sort={table.sort}
        onSort={table.setSort}
        compact={table.compact}
        sticky
        empty={<NoResults table={table} />}
        footer={<Pager table={table} />}
      />
    </>
  );
}
