import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ActivityEvent } from '../../api/types';
import { useWsEvent } from '../../api/WebSocketProvider';
import { oneAtATime } from '../../lib/oneAtATime';
import { useNotifications } from '../../notifications/NotificationProvider';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Column, type Filter } from '../../table/useTable';
import type { Discovery, DiscoveryDecision, ImplementationLogEntry } from '../../types';
import { WithSidePanel } from '../../ui/SidePanel';
import { StatusBadge } from '../../ui/StatusBadge';
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '../../ui/states';
import { Time } from '../../ui/Time';
import { useActivity } from '../activity/useActivity';
import { LogDetails } from './LogDetails';

export type LogRow = Extract<ActivityEvent, { type: 'task-logged' }>;
const NONE: LogRow[] = [];
const rowId = (log: LogRow) => log.logId;

interface SpecLogs { entries: ImplementationLogEntry[]; error?: string }

/** The full records of one spec. The list itself only needs a line per record. */
function useSpecLogs(specName: string | null) {
  const { getImplementationLogs } = useApi();
  const [data, setData] = useState<ReadonlyMap<string, SpecLogs>>(new Map());
  const full = specName ? data.get(specName) : undefined;
  const loadOf = useMemo(() => {
    const loads = new Map<string, ReturnType<typeof oneAtATime>>();
    const create = (name: string) => oneAtATime(() =>
      getImplementationLogs(name).then(
        ({ entries }) => setData((prev) => new Map(prev).set(name, { entries })),
        // Without an answer the page keeps what it has
        (e: Error) => setData((prev) => (prev.has(name) ? prev : new Map(prev).set(name, { entries: [], error: e.message }))),
      ),
    );
    return (name: string) => {
      if (!loads.has(name)) loads.set(name, create(name));
      return loads.get(name)!;
    };
  }, [getImplementationLogs]);
  useEffect(() => {
    if (specName) void loadOf(specName).run();
  }, [loadOf, specName]);
  const change = (name: string, next: (entries: ImplementationLogEntry[]) => ImplementationLogEntry[]) => {
    loadOf(name).runAgainIfRunning();
    setData((prev) => (prev.has(name) ? new Map(prev).set(name, { entries: next(prev.get(name)!.entries) }) : prev));
  };
  useWsEvent<{ specName: string; entries: ImplementationLogEntry[] }>('implementation-log-update', (update) => change(update.specName, () => update.entries));
  // Comes after a connection, and when live updates may have been lost
  useWsEvent('initial', () => specName && void loadOf(specName).run());
  return { full, change, reload: (name: string) => loadOf(name).run() };
}

/** What still needs a person: new discoveries, and plans that should change. Without either, only how many there are. */
function DiscoveryMarks({ discoveries, newDiscoveries, planChanges }: LogRow) {
  const { t } = useTranslation();
  if (!discoveries) return null;
  return (
    <span className="flex flex-wrap gap-x-2 gap-y-1">
      {newDiscoveries > 0 && <StatusBadge status="in-review" label={t('logs.discoveries.newCount', { count: newDiscoveries })} />}
      {planChanges > 0 && <StatusBadge status="changes-requested" label={t('logs.discoveries.decision.plan-change')} />}
      {!newDiscoveries && !planChanges && <StatusBadge status="written" label={t('logs.discoveries.count', { count: discoveries })} />}
    </span>
  );
}

interface Props {
  specName?: string;
  header?: (logs: LogRow[] | undefined) => ReactNode;
}

/** What agents did for each task, as they reported it. */
export function LogsView({ specName, header }: Props) {
  const { t, i18n } = useTranslation();
  const { projectId, specs, decideDiscovery } = useApi();
  const { toast } = useNotifications();
  const { data, error, refresh } = useActivity();
  const [params, setParams] = useSearchParams();

  const logs = useMemo(
    () => data?.events.filter((e): e is LogRow => e.type === 'task-logged' && (!specName || e.specName === specName)),
    [data, specName],
  );
  const titles = useMemo(() => new Map(specs.map((s) => [s.name, s.displayName])), [specs]);
  const titleOf = (name: string) => titles.get(name) ?? name;
  const chosen = params.get('spec')?.split(',') ?? [];
  const single = specName ?? (chosen.length === 1 ? chosen[0]! : null);
  const open = logs?.find((log) => log.logId === params.get('log')) ?? null;
  const { full, change, reload } = useSpecLogs(open?.specName ?? single);
  // With the full records at hand, the search also finds files and artifacts
  const texts = useMemo(() => new Map(full?.entries.map((entry) => [entry.id, JSON.stringify([entry.filesCreated, entry.filesModified, entry.artifacts, entry.discoveries])])), [full]);

  const hrefOf = (log: LogRow) => {
    const next = new URLSearchParams(params);
    next.set('log', log.logId);
    return `?${next}`;
  };
  const columns: Column<LogRow>[] = [
    { id: 'at', header: t('activity.columns.time'), sort: (x) => x.at, cell: (x) => <Time at={x.at} absolute />, className: 'tabular whitespace-nowrap text-ink-2' },
    { id: 'summary', header: t('logs.columns.summary'), phone: true, className: FILL, sort: (x) => x.summary, cell: (x) => (
      // The text has its own direction, the row follows the page. Marks go below a text that leaves them no room.
      <span dir={i18n.dir()} className="flex flex-wrap items-center gap-x-2 gap-y-1 md:py-1.5">
        <RowLink dir="auto" to={hrefOf(x)} title={x.summary} className="max-w-full md:truncate">{x.summary}</RowLink>
        <DiscoveryMarks {...x} />
      </span>
    ) },
    ...(specName ? [] : [{ id: 'specName', header: t('reviews.columns.spec'), room: 'medium' as const, optional: true, sort: (x: LogRow) => titleOf(x.specName), cell: (x: LogRow) => titleOf(x.specName), className: 'max-w-72 truncate text-ink-2' }]),
    { id: 'taskId', header: t('logs.columns.task'), phone: true, align: 'end', sort: (x) => x.taskId, cell: (x) => x.taskId, className: 'tabular' },
    { id: 'files', header: t('logs.columns.files'), align: 'end', room: 'medium', optional: true, sort: (x) => x.files, cell: (x) => x.files, className: 'tabular' },
    { id: 'added', header: t('logs.columns.added'), align: 'end', optional: true, sort: (x) => x.linesAdded, cell: (x) => <bdi dir="ltr" className="text-ok">+{x.linesAdded}</bdi>, className: 'tabular' },
    { id: 'removed', header: t('logs.columns.removed'), align: 'end', optional: true, sort: (x) => x.linesRemoved, cell: (x) => <bdi dir="ltr" className="text-bad">−{x.linesRemoved}</bdi>, className: 'tabular' },
  ];
  const taskIds = single ? [...new Set(logs?.filter((x) => x.specName === single).map((x) => x.taskId))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
  const filters: Filter<LogRow>[] = [
    ...(specName ? [] : [{ id: 'spec', label: t('reviews.columns.spec'), value: (x: LogRow) => x.specName, options: [...new Set(logs?.map((x) => x.specName))].sort().map((value) => ({ value, label: titleOf(value) })) }]),
    // Task numbers only mean something inside one spec
    ...(single ? [{ id: 'task', label: t('logs.columns.task'), value: (x: LogRow) => x.taskId, options: taskIds.map((value) => ({ value, label: value })) }] : []),
    // Only where there is something to find, or a link asks for it
    ...(params.has('discoveries') || logs?.some((x) => x.discoveries)
      ? [{
          id: 'discoveries',
          label: t('logs.discoveries.title'),
          value: (x: LogRow) => [...(x.newDiscoveries ? ['new'] : []), ...(x.planChanges ? ['plan-change'] : [])],
          options: [{ value: 'new', label: t('logs.discoveries.new') }, { value: 'plan-change', label: t('logs.discoveries.decision.plan-change') }],
        }]
      : []),
  ];
  const table = useTable({
    name: specName ? 'spec-logs' : 'logs',
    projectId,
    rows: logs ?? NONE,
    rowId,
    columns,
    filters,
    search: (x) => `${x.summary} ${x.taskId} ${titleOf(x.specName)} ${texts.get(x.logId) ?? ''}`,
    defaultSort: '-at',
  });
  const decide = async (log: LogRow, item: Discovery, decision: DiscoveryDecision) => {
    const { ok, status, data: saved, error: problem } = await decideDiscovery(log.specName, log.logId, item, decision);
    if (!ok || !saved) {
      // The page shows what is saved now
      await reload(log.specName);
      if (status === 412) return 'changed';
      toast({ tone: 'error', message: t('logs.discoveries.failed'), detail: problem });
      return 'failed';
    }
    change(log.specName, (entries) =>
      entries.map((entry) => (entry.id === log.logId ? { ...entry, discoveries: entry.discoveries?.map((found) => (found.id === item.id ? saved.discovery : found)) } : entry)),
    );
    refresh();
    return 'saved';
  };
  const entry = open && full?.entries.find((item) => item.id === open.logId);

  return (
    <WithSidePanel
      onClose={() => {
        const next = new URLSearchParams(params);
        next.delete('log');
        setParams(next, { replace: true });
      }}
      panel={
        open && {
          title: t('logs.panelTitle', { task: open.taskId }),
          content: entry ? (
            <LogDetails key={entry.id} entry={entry} onDecide={(item, decision) => decide(open, item, decision)} specName={open.specName} specTitle={titleOf(open.specName)} />
          ) : (
            <div className="p-4">{full ? <ErrorState title={t('ui.loadFailed')} detail={full.error} /> : <Skeleton />}</div>
          ),
        }
      }
    >
      <div className="mx-auto w-full max-w-[105rem] px-4 py-5 sm:px-6">
        {header?.(logs)}
        {!logs && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={refresh} /> : <SkeletonRows rows={8} />)}
        {logs?.length === 0 && (
          <EmptyState title={t('logs.none')} command={t('logs.prompt')}>
            {t('logs.noneHint')}
          </EmptyState>
        )}
        {logs && logs.length > 0 && (
          <>
            <Toolbar table={table} searchLabel={t(single ? 'logs.searchFull' : 'logs.search')} />
            <DataTable
              label={t('nav.logs')}
              columns={table.columns}
              rows={table.rows}
              rowId={rowId}
              rowHref={hrefOf}
              activeId={open?.logId}
              sort={table.sort}
              onSort={table.setSort}
              compact={table.compact}
              sticky
              empty={<NoResults table={table} />}
              footer={<Pager table={table} />}
            />
          </>
        )}
      </div>
    </WithSidePanel>
  );
}
