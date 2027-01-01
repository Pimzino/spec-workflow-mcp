import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { useIsTeam } from '../../api/AuthProvider';
import type { ActivityEvent } from '../../api/types';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Column, type Filter } from '../../table/useTable';
import { StatusBadge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';
import { useDescribe } from './useActivity';

const TYPES: ActivityEvent['type'][] = ['task-logged', 'review-requested', 'review-decided', 'document-changed'];

const whoOf = (e: ActivityEvent) => ('who' in e ? e.who : undefined);

/** Who asked for a review or decided. Only the dashboard knows, and only since there are accounts. */
function Who({ event }: { event: ActivityEvent }) {
  const { t } = useTranslation();
  const who = whoOf(event);
  if (who === undefined) return null;
  const [name, detail] = who ? [who.agent ? t('activity.agentOf', { name: who.person }) : who.person, who.agent] : [t('activity.notKnown'), t(event.type === 'review-decided' ? 'activity.notKnownHint' : 'activity.notKnownAgent')];
  return (
    <>
      {/* The name has its own direction, and the line follows the page */}
      <span className="block">
        <bdi>{name}</bdi>
      </span>
      {detail && (
        <span className="block text-xs text-ink-3">
          <bdi>{detail}</bdi>
        </span>
      )}
    </>
  );
}

/** Everything that happened, newest first. `ofSpec` leaves out what is the same in every row. */
export function ActivityTable({ events, ofSpec }: { events: ActivityEvent[]; ofSpec?: boolean }) {
  const { t, i18n } = useTranslation();
  const { projectId, specs } = useApi();
  const describe = useDescribe();
  const isTeam = useIsTeam();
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
        cell: (e) => (
          <>
            <RowLink to={describe(e).href}>{ofSpec && e.type === 'task-logged' ? e.summary : describe(e).subject}</RowLink>
            {isTeam && <span dir={i18n.dir()} className="block text-xs text-ink-2 md:hidden"><Time at={e.at} absolute /><Who event={e} /></span>}
          </>
        ),
      },
      ...(isTeam ? [{ id: 'who', header: t('activity.columns.who'), className: 'max-w-72 min-w-56 py-1.5 wrap-break-word', sort: (e: ActivityEvent) => whoOf(e)?.person ?? '', cell: (e: ActivityEvent) => <Who event={e} /> }] : []),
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
    [t, i18n, describe, ofSpec, isTeam],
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
    search: (e) => `${describe(e).title} ${describe(e).subject} ${whoOf(e)?.person ?? ''} ${e.type === 'task-logged' ? e.summary : ''}`,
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
