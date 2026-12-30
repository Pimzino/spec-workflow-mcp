import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { specStatus, waitingReviews } from '../../api/phases';
import { Page, PageHeader } from '../../app/Page';
import { useMedia } from '../../lib/useMedia';
import { useTime } from '../../lib/time';
import { DataTable } from '../../table/DataTable';
import { ButtonLink } from '../../ui/Button';
import { Panel } from '../../ui/Panel';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { reviewHref, useReviewColumns } from '../reviews/columns';
import { specHref, useSpecColumns } from '../specs/columns';
import { Environment, RecentActivity } from './Aside';


function Metric({ label, value, detail, to }: { label: string; value: string | number; detail: string; to: string }) {
  return (
    <Link to={to} className="group block border-line px-4 py-2.5 hover:bg-hover focus-visible:-outline-offset-2 not-first:border-s max-lg:nth-3:border-s-0 max-lg:nth-[n+3]:border-t">
      <span className="block text-xs text-ink-3">{label}</span>
      <span className="tabular mt-0.5 flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl font-semibold tracking-[-0.01em]">{value}</span>
        <span className="text-xs text-ink-3">{detail}</span>
      </span>
    </Link>
  );
}

export function OverviewPage() {
  const { t, i18n } = useTranslation();
  const { approvals, specs, loaded, error, reloadAll } = useApi();
  const time = useTime();
  // The page should fit without scrolling, so a taller window shows more rows
  const rows = useMedia('(min-height: 1000px)') ? { queue: 8, specs: 12, activity: 13 } : { queue: 5, specs: 8, activity: 9 };
  const review = useReviewColumns();
  const spec = useSpecColumns();
  const waiting = useMemo(() => waitingReviews(approvals), [approvals]);
  const recent = useMemo(() => {
    const unfinished = specs.filter((s) => specStatus(s, approvals) !== 'completed');
    return unfinished.sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''));
  }, [specs, approvals]);

  if (!loaded) return <Page>{error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={reloadAll} /> : <SkeletonRows rows={8} />}</Page>;

  const total = (key: 'total' | 'completed' | 'blocked') => specs.reduce((sum, s) => sum + (s.taskProgress?.[key] ?? 0), 0);
  const [tasks, done, blocked] = [total('total'), total('completed'), total('blocked')];
  const running = specs.filter((s) => ['in-progress', 'blocked'].includes(specStatus(s, approvals))).length;
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(tasks ? done / tasks : 0);
  const oldest = waiting[0]?.createdAt;
  const latest = [...specs.map((s) => s.lastModified ?? ''), ...waiting.map((a) => a.createdAt ?? '')].sort().at(-1);

  return (
    <Page>
      <PageHeader
        title={t('nav.overview')}
        facts={latest && t('overview.latest', { time: time.relative(latest) })}
        actions={waiting[0] && <ButtonLink variant="primary" to={reviewHref(waiting[0])}>{t('reviews.openOldest')}</ButtonLink>}
      />
      <section aria-label={t('overview.summary')} className="mb-5 grid grid-cols-2 overflow-clip rounded-panel border border-line bg-paper lg:grid-cols-4">
        <Metric to="/reviews" label={t('overview.pending')} value={waiting.length} detail={oldest ? t('overview.oldest', { age: time.duration(oldest) }) : t('overview.queueEmpty')} />
        <Metric to="/specs?status=in-progress,blocked" label={t('overview.running')} value={running} detail={t('overview.ofSpecs', { count: specs.length })} />
        <Metric to="/tasks?status=completed" label={t('overview.done')} value={t('overview.doneOf', { done, total: tasks })} detail={percent} />
        <Metric to="/tasks?status=blocked" label={t('overview.blocked')} value={blocked} detail={blocked ? t('overview.inSpecs', { count: specs.filter((s) => s.taskProgress?.blocked).length }) : t('overview.noneBlocked')} />
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_18.5rem]">
        <div className="min-w-0 space-y-5">
          <Panel title={t('overview.queue')} link={waiting.length > rows.queue ? { to: '/reviews', label: t('overview.viewAll', { count: waiting.length }) } : undefined}>
            {waiting.length ? (
              <DataTable label={t('overview.queue')} compact columns={review.filter((c) => ['title', 'kind', 'age'].includes(c.id))} rows={waiting.slice(0, rows.queue)} rowId={(a) => a.id} rowHref={reviewHref} />
            ) : (
              <EmptyState title={t('reviews.none')}>{t('overview.queueHint')}</EmptyState>
            )}
          </Panel>
          <Panel title={t('overview.delivery')} link={specs.length ? { to: '/specs', label: t('overview.viewAll', { count: specs.length }) } : undefined}>
            {recent.length ? (
              <DataTable
                label={t('overview.delivery')}
                compact
                columns={[spec.name!, { ...spec.phases!, room: undefined }, { ...spec.current!, room: 'wide' as const }, spec.status!, spec.count!, spec.changed!].map((c) => ({ ...c, phone: c.id === 'name' || c.id === 'status' }))}
                rows={recent.slice(0, rows.specs)}
                rowId={(s) => s.name}
                rowHref={(s) => specHref(s)}
              />
            ) : (
              <EmptyState title={t(specs.length ? 'overview.allDone' : 'specs.none')} command={t('overview.specPrompt')}>
                {t('overview.specPromptHint')}
              </EmptyState>
            )}
          </Panel>
        </div>
        <div className="min-w-0 space-y-5">
          <RecentActivity shown={rows.activity} />
          <Environment />
        </div>
      </div>
    </Page>
  );
}
