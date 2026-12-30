import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ActivityEvent } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Column, type Filter } from '../../table/useTable';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { StatusBadge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';
import { useActivity, useDescribe } from './useActivity';

const NONE: ActivityEvent[] = [];
const TYPES: ActivityEvent['type'][] = ['task-logged', 'review-requested', 'review-decided', 'document-changed'];

export default function ActivityPage() {
  const { t } = useTranslation();
  const { specs } = useApi();
  const { data, error, refresh } = useActivity();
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
        cell: (e) => <RowLink to={describe(e).href}>{describe(e).subject}</RowLink>,
      },
      { id: 'detail', room: 'wide', header: t('activity.columns.detail'), optional: true, className: 'max-w-md truncate text-ink-2', cell: (e) => (e.type === 'task-logged' ? e.summary : '') },
      {
        id: 'lines',
        header: t('activity.columns.lines'),
        align: 'end',
        optional: true,
        sort: (e) => (e.type === 'task-logged' ? e.linesAdded + e.linesRemoved : 0),
        className: 'tabular whitespace-nowrap',
        cell: (e) =>
          e.type === 'task-logged' && (
            <>
              <span className="text-ok">+{e.linesAdded}</span> <span className="text-bad">−{e.linesRemoved}</span>
            </>
          ),
      },
    ],
    [t, describe],
  );
  const filters = useMemo<Filter<ActivityEvent>[]>(
    () => [
      { id: 'type', label: t('activity.columns.event'), value: (e) => e.type, options: TYPES.map((value) => ({ value, label: t(`activity.types.${value}`) })) },
      { id: 'spec', label: t('reviews.columns.spec'), value: (e) => e.specName, options: specs.map((s) => ({ value: s.name, label: s.displayName })) },
    ],
    [t, specs],
  );
  const table = useTable({
    name: 'activity',
    rows: data?.events ?? NONE,
    rowId: (e) => describe(e).key,
    columns,
    filters,
    search: (e) => `${describe(e).title} ${describe(e).subject} ${e.type === 'task-logged' ? e.summary : ''}`,
    defaultSort: '-at',
  });
  return (
    <Page>
      <PageHeader title={t('nav.activity')} facts={data && t('activity.facts', { count: data.total })} />
      {!data && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={refresh} /> : <SkeletonRows rows={8} />)}
      {data?.total === 0 && <EmptyState title={t('activity.none')} />}
      {data && data.total > 0 && (
        <>
          <Toolbar table={table} searchLabel={t('activity.search')} />
          <DataTable label={t('nav.activity')} columns={table.columns} rows={table.rows} rowId={table.rowId} rowHref={(e) => describe(e).href} sort={table.sort} onSort={table.setSort} compact={table.compact} sticky empty={<NoResults table={table} />} footer={<Pager table={table} />} />
        </>
      )}
    </Page>
  );
}
