import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ProjectTask, TaskStatus } from '../../api/types';
import { useWsEvent } from '../../api/WebSocketProvider';
import { Page, PageHeader } from '../../app/Page';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Column, type Filter } from '../../table/useTable';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { StatusBadge } from '../../ui/StatusBadge';

const NONE: ProjectTask[] = [];
const STATUSES: TaskStatus[] = ['blocked', 'in-progress', 'pending', 'completed'];
const rowId = (task: ProjectTask) => `${task.specName}#${task.id}`;
const href = (task: ProjectTask) => `/tasks?spec=${encodeURIComponent(task.specName)}&task=${encodeURIComponent(task.id)}`;

/** The tasks of every active spec. */
export default function TasksPage() {
  const { t } = useTranslation();
  const { specs, getTasks } = useApi();
  const [tasks, setTasks] = useState<ProjectTask[]>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  useWsEvent('task-status-update', refresh);
  useEffect(() => {
    let live = true;
    getTasks().then((next) => live && setTasks(next), (e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [getTasks, version]);

  const titles = useMemo(() => new Map(specs.map((s) => [s.name, s.displayName])), [specs]);
  const columns = useMemo<Column<ProjectTask>[]>(
    () => [
      { id: 'id', header: t('tasks.columns.id'), sort: (x) => x.id, cell: (x) => x.id, className: 'tabular font-mono text-xs text-ink-3' },
      { id: 'task', header: t('tasks.columns.task'), phone: true, className: FILL, sort: (x) => x.description, cell: (x) => <RowLink to={href(x)}>{x.description}</RowLink> },
      { id: 'status', header: t('specs.columns.status'), phone: true, sort: (x) => STATUSES.indexOf(x.status), cell: (x) => <StatusBadge status={x.status} /> },
      { id: 'spec', header: t('reviews.columns.spec'), optional: true, sort: (x) => titles.get(x.specName) ?? '', cell: (x) => titles.get(x.specName) ?? x.specName, className: 'max-w-72 truncate text-ink-2' },
      { id: 'reason', room: 'wide', header: t('tasks.columns.reason'), optional: true, cell: (x) => x.blockedReason, className: 'max-w-72 truncate text-ink-2' },
    ],
    [t, titles],
  );
  const filters = useMemo<Filter<ProjectTask>[]>(
    () => [{ id: 'status', label: t('specs.columns.status'), value: (x) => x.status, options: STATUSES.map((value) => ({ value, label: t(`status.${value}`) })) }],
    [t],
  );
  const table = useTable({ name: 'tasks', rows: tasks ?? NONE, rowId, columns, filters, search: (x) => `${x.id} ${x.description} ${titles.get(x.specName)}`, defaultSort: 'status' });
  const count = (status: TaskStatus) => tasks?.filter((x) => x.status === status).length ?? 0;

  return (
    <Page>
      <PageHeader title={t('nav.tasks')} facts={tasks && t('tasks.facts', { done: count('completed'), total: tasks.length, blocked: count('blocked') })} />
      {!tasks && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={refresh} /> : <SkeletonRows rows={8} />)}
      {tasks?.length === 0 && <EmptyState title={t('tasks.none')}>{t('tasks.noneHint')}</EmptyState>}
      {tasks && tasks.length > 0 && (
        <>
          <Toolbar table={table} searchLabel={t('tasks.search')} />
          <DataTable label={t('nav.tasks')} columns={table.columns} rows={table.rows} rowId={rowId} rowHref={href} sort={table.sort} onSort={table.setSort} compact={table.compact} sticky empty={<NoResults table={table} />} footer={<Pager table={table} />} />
        </>
      )}
    </Page>
  );
}
