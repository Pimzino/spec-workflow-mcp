import { useTranslation } from 'react-i18next';
import type { AutomationJob } from '../../types';
import { Facts } from '../../ui/Panel';
import { PanelSection } from '../../ui/SidePanel';
import { ErrorState, Skeleton } from '../../ui/states';
import { StatusBadge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';
import { outcomeOf, scheduleName, useJobHistory } from './jobs';

const OUTCOME_STATUS = { succeeded: 'completed', partlyFailed: 'changes-requested', failed: 'rejected' } as const;

export function useScheduleText() {
  const { t } = useTranslation();
  return (cron: string) => {
    const name = scheduleName(cron);
    return name ? t(`automation.schedules.${name}`) : cron;
  };
}

/** What a run did. Moving to the archive and deleting are never added up. */
export function useCounts() {
  const { t } = useTranslation();
  return ({ archived = 0, deleted = 0 }: { archived?: number; deleted?: number }) => t('automation.counts', { archived, deleted });
}

export function JobDetails({ job }: { job: AutomationJob }) {
  const { t, i18n } = useTranslation();
  const { data, error } = useJobHistory(job.id, job.lastRun);
  const schedule = useScheduleText();
  const counts = useCounts();
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' });
  return (
    <>
      {job.problem && (
        <PanelSection>
          <p className="font-medium text-bad"><bdi>{job.problem}</bdi></p>
          <p className="mt-1 text-ink-2">{t('automation.cannotRunHint')}</p>
        </PanelSection>
      )}
      <PanelSection>
        <Facts
          items={[
            { label: t('automation.columns.action'), value: t(`automation.types.${job.type}`) },
            { label: t('automation.columns.age'), value: t('automation.days', { count: job.config.daysOld }) },
            { label: t('automation.columns.schedule'), value: schedule(job.schedule) },
            { label: t('automation.cron'), value: <code className="font-mono text-xs">{job.schedule}</code> },
          ]}
        />
        <p className="mt-3 text-ink-3">{t(`automation.effect.${job.type}`)}</p>
      </PanelSection>
      {error && (
        <div className="p-4">
          <ErrorState title={t('ui.loadFailed')} detail={error} />
        </div>
      )}
      {!data && !error && (
        <PanelSection>
          <Skeleton />
        </PanelSection>
      )}
      {data && (
        <>
          <PanelSection title={t('automation.totals')}>
            <Facts
              className="tabular"
              items={[
                { label: t('automation.runs'), value: data.stats.totalExecutions },
                { label: t('automation.successRate'), value: data.stats.totalExecutions ? percent.format(data.stats.successRate / 100) : '—' },
                { label: t('automation.archived'), value: data.stats.totalItemsArchived ?? 0 },
                { label: t('automation.deleted'), value: data.stats.totalItemsDeleted },
              ]}
            />
          </PanelSection>
          <PanelSection title={t('automation.recentRuns')}>
            {data.runs.length === 0 && <p className="text-ink-3">{t('automation.neverRun')}</p>}
            <ol className="divide-y divide-line">
              {data.runs.map((run) => (
                <li key={run.executedAt} className="tabular space-y-1 py-2 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-3">
                    <StatusBadge plain status={OUTCOME_STATUS[outcomeOf(run)]} label={t(`automation.${outcomeOf(run)}`)} />
                    <Time at={run.executedAt} absolute className="text-xs text-ink-3" />
                  </div>
                  <p className="text-xs text-ink-2">
                    {counts({ archived: run.itemsArchived, deleted: run.itemsDeleted })} · {t('automation.checked', { count: run.itemsProcessed })} ·{' '}
                    {t('automation.seconds', { value: number.format(run.duration / 1000) })}
                  </p>
                  {run.error && <p className="text-xs break-words text-bad"><bdi>{run.error}</bdi></p>}
                </li>
              ))}
            </ol>
          </PanelSection>
        </>
      )}
    </>
  );
}
