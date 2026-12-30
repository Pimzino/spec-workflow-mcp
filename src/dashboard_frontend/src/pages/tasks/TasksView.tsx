import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DocumentTextIcon, EllipsisHorizontalIcon, ListBulletIcon, ViewColumnsIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import type { ProjectTask, TaskStatus } from '../../api/types';
import { copyText } from '../../lib/copy';
import { mayLeave } from '../../lib/unsaved';
import { useStoredState } from '../../lib/useStoredState';
import { useNotifications } from '../../notifications/NotificationProvider';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Column, type Filter } from '../../table/useTable';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { WithSidePanel } from '../../ui/SidePanel';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { SegmentedControl } from '../../ui/Tabs';
import { BlockDialog } from './BlockDialog';
import { usePhases } from './phases';
import { StatusMenu, TASK_STATUSES } from './StatusMenu';
import { promptOf, TaskDetails } from './TaskDetails';
import { taskKey, useTasks } from './useTasks';

const TaskBoard = lazy(() => import('./TaskBoard'));
const NONE: ProjectTask[] = [];

interface Props {
  /** Shows the tasks of one spec only. */
  specName?: string;
  /** Sits above the list and scrolls with it. */
  header?: (tasks: ProjectTask[] | undefined) => ReactNode;
  /** The file behind the tasks, as a third view. */
  document?: ReactNode;
}

/** Tasks as a table or a board, with the details of one task next to it. */
export function TasksView({ specName, header, document }: Props) {
  const { t } = useTranslation();
  const { projectId, specs, getSpecTasksProgress } = useApi();
  const { toast } = useNotifications();
  const { tasks: all, error, reload, setStatus } = useTasks();
  const [params, setParams] = useSearchParams();
  const [chosenView, setView] = useStoredState<'list' | 'board' | 'document'>('swm:tasks:view', 'list');
  const [blocking, setBlocking] = useState<ProjectTask | null>(null);

  const tasks = useMemo(() => (specName ? all?.filter((task) => task.specName === specName) : all), [all, specName]);
  const titles = useMemo(() => new Map(specs.map((s) => [s.name, s.displayName])), [specs]);
  const titleOf = (task: ProjectTask) => titles.get(task.specName) ?? task.specName;
  const chosen = params.get('spec')?.split(',') ?? [];
  const single = specName ?? (chosen.length === 1 ? chosen[0]! : null);
  const phases = usePhases(single, specs.find((s) => s.name === single)?.phases?.tasks?.lastModified);

  // `task` is an id while one spec is on screen, and `spec/id` otherwise
  const wanted = params.get('task');
  const openKey = wanted && (wanted.includes('/') ? wanted : single && `${single}/${wanted}`);
  const open = tasks?.find((task) => taskKey(task) === openKey) ?? null;
  const hrefOf = (task: ProjectTask) => {
    const next = new URLSearchParams(params);
    next.set('task', single ? task.id : taskKey(task));
    return `?${next}`;
  };
  const close = () => {
    const next = new URLSearchParams(params);
    next.delete('task');
    setParams(next, { replace: true });
  };
  const change = (task: ProjectTask, status: TaskStatus) => (status === 'blocked' ? setBlocking(task) : void setStatus(task, status));
  const copyPrompt = async (task: ProjectTask) => {
    const details = await getSpecTasksProgress(task.specName).then(({ taskList }) => taskList.find((item) => item.id === task.id), () => undefined);
    const text = promptOf(details ?? { id: task.id }, task.specName);
    if (await copyText(text)) toast({ tone: 'success', message: t('tasks.promptCopied', { id: task.id }) });
    else toast({ tone: 'error', message: t('ui.copyFailed'), detail: text });
  };

  const columns: Column<ProjectTask>[] = [
    { id: 'id', header: t('tasks.columns.id'), sort: (x) => x.id, cell: (x) => x.id, className: 'tabular font-mono text-xs text-ink-3' },
    {
      id: 'task',
      header: t('tasks.columns.task'),
      phone: true,
      className: FILL,
      sort: (x) => x.description,
      cell: (x) => (
        <RowLink to={hrefOf(x)} title={x.description}>
          {x.description}
        </RowLink>
      ),
    },
    { id: 'status', header: t('specs.columns.status'), phone: true, sort: (x) => TASK_STATUSES.indexOf(x.status), cell: (x) => <StatusMenu task={x} onChange={(status) => change(x, status)} /> },
    ...(specName ? [] : [{ id: 'spec', header: t('reviews.columns.spec'), room: 'medium' as const, optional: true, sort: titleOf, cell: titleOf, className: 'max-w-72 truncate text-ink-2' }]),
    { id: 'reason', header: t('tasks.columns.reason'), room: 'wide', optional: true, cell: (x) => <span title={x.blockedReason}>{x.blockedReason}</span>, className: 'max-w-64 truncate text-ink-2' },
    { id: 'file', header: t('reviews.columns.file'), optional: 'hidden', cell: (x) => <bdi dir="ltr">{x.files?.join(', ')}</bdi>, className: 'max-w-72 truncate font-mono text-xs text-ink-3' },
  ];
  const filters: Filter<ProjectTask>[] = [
    { id: 'status', label: t('specs.columns.status'), value: (x) => x.status, options: TASK_STATUSES.map((value) => ({ value, label: t(`status.${value}`) })) },
    ...(specName ? [] : [{ id: 'spec', label: t('reviews.columns.spec'), value: (x: ProjectTask) => x.specName, options: specs.filter((s) => s.phases?.tasks?.exists).map((s) => ({ value: s.name, label: s.displayName })) }]),
  ];
  const table = useTable({
    name: specName ? 'spec-tasks' : 'tasks',
    projectId,
    rows: tasks ?? NONE,
    rowId: taskKey,
    columns,
    filters,
    search: (x) => `${x.id} ${x.description} ${titleOf(x)} ${x.files?.join(' ')}`,
    defaultSort: single ? 'id' : 'status',
  });
  const view = chosenView === 'document' && !document ? 'list' : chosenView;
  const switcher = (
    <SegmentedControl
      label={t('tasks.view')}
      value={view}
      onChange={async (next) => {
        if (await mayLeave()) setView(next);
      }}
      items={[
        { id: 'list', label: t('tasks.list'), icon: <ListBulletIcon className="md:@max-[42rem]:hidden" /> },
        { id: 'board', label: t('tasks.board'), icon: <ViewColumnsIcon className="md:@max-[42rem]:hidden" /> },
        ...(document ? [{ id: 'document' as const, label: t('review.views.document'), icon: <DocumentTextIcon className="md:@max-[42rem]:hidden" /> }] : []),
      ]}
    />
  );
  const next = tasks?.find((task) => task.status === 'in-progress') ?? tasks?.find((task) => task.status === 'pending');

  return (
    <WithSidePanel
      onClose={close}
      panel={
        open && {
          title: t('tasks.panelTitle', { id: open.id }),
          content: <TaskDetails task={open} specTitle={titleOf(open)} onStatus={(status) => change(open, status)} />,
        }
      }
    >
      <div className="mx-auto w-full max-w-[105rem] px-4 py-5 sm:px-6">
        {header?.(tasks)}
        {!tasks && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={reload} /> : <SkeletonRows rows={8} />)}
        {tasks?.length === 0 && view !== 'document' && <EmptyState title={t('tasks.none')}>{t('tasks.noneHint')}</EmptyState>}
        {/* The file is there also when the list could not be read */}
        {(tasks || document) && view === 'document' && (
          <>
            <div className="mb-3">{switcher}</div>
            {document}
          </>
        )}
        {tasks && tasks.length > 0 && view !== 'document' && (
          <>
            <Toolbar table={table} searchLabel={t('tasks.search')}>
              {switcher}
              {single && next && (
                <Button onClick={() => setParams((prev) => ({ ...Object.fromEntries(prev), task: next.id }))}>{t(next.status === 'in-progress' ? 'tasks.openCurrent' : 'tasks.openNext', { id: next.id })}</Button>
              )}
            </Toolbar>
            {view === 'board' ? (
              <Suspense fallback={<SkeletonRows rows={4} />}>
                <TaskBoard tasks={table.found} activeKey={openKey} specTitle={single ? undefined : titleOf} href={hrefOf} onStatus={change} />
              </Suspense>
            ) : (
              <DataTable
                label={t('nav.tasks')}
                columns={table.columns}
                rows={table.rows}
                rowId={taskKey}
                rowHref={hrefOf}
                activeId={openKey}
                groupOf={single && table.sort === 'id' ? (task) => phases.get(task.id) : undefined}
                rowMenu={(task) => (
                  <Menu
                    label={task.description}
                    placement="bottom-end"
                    trigger={(props) => (
                      <IconButton {...props} label={t('table.actionsFor', { name: `${task.id}. ${task.description}` })}>
                        <EllipsisHorizontalIcon />
                      </IconButton>
                    )}
                    items={[{ id: 'copy', label: t('tasks.copyPrompt'), onSelect: () => void copyPrompt(task) }]}
                  />
                )}
                sort={table.sort}
                onSort={table.setSort}
                compact={table.compact}
                sticky
                empty={<NoResults table={table} />}
                footer={<Pager table={table} />}
              />
            )}
          </>
        )}
      </div>
      <BlockDialog task={blocking} onClose={() => setBlocking(null)} onBlock={(reason) => blocking && void setStatus(blocking, 'blocked', reason)} />
    </WithSidePanel>
  );
}
