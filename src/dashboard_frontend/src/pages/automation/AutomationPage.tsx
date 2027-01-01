import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EllipsisHorizontalIcon, PlusIcon } from '@heroicons/react/24/outline';
import { useMay } from '../../api/AuthProvider';
import { PageHeader } from '../../app/Page';
import { useNotifications } from '../../notifications/NotificationProvider';
import { DataTable, FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import type { AutomationJob } from '../../types';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Switch } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { WithSidePanel } from '../../ui/SidePanel';
import { StatusBadge } from '../../ui/StatusBadge';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { Time } from '../../ui/Time';
import { JobDetails, useCounts, useScheduleText } from './JobDetails';
import { JobForm } from './JobForm';
import { outcomeOf, useJobs } from './jobs';

/** Cleanup jobs that run on a schedule, for all projects. */
export default function AutomationPage() {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const isAdmin = useMay('admin');
  const { jobs, error, load, create, update, remove, run } = useJobs();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<AutomationJob | 'new' | null>(null);
  const [asking, setAsking] = useState<{ job: AutomationJob; action: 'run' | 'remove' } | null>(null);
  const [busy, setBusy] = useState(false);
  const schedule = useScheduleText();
  const counts = useCounts();
  const open = jobs?.find((job) => job.id === params.get('job')) ?? null;
  const hrefOf = (job: AutomationJob) => `?job=${encodeURIComponent(job.id)}`;
  const failed = (message: string, detail?: string) => toast({ tone: 'error', message, detail });

  const confirm = async () => {
    if (!asking) return;
    const { job, action } = asking;
    setBusy(true);
    if (action === 'run') {
      const { ok, data, error: problem } = await run(job.id);
      if (!ok || !data) failed(t('automation.runFailed', { name: job.name }), problem);
      else {
        const done = counts({ archived: data.itemsArchived, deleted: data.itemsDeleted });
        const outcome = outcomeOf(data);
        if (outcome === 'succeeded') toast({ tone: 'success', message: t('automation.runDone', { name: job.name }), detail: done });
        else if (outcome === 'partlyFailed') failed(t('automation.runPartlyFailed', { name: job.name }), `${done}. ${data.error ?? ''}`);
        else failed(t('automation.runFailed', { name: job.name }), data.error);
      }
    } else {
      const result = await remove(job.id);
      if (!result.ok) failed(t('automation.saveFailed', { name: job.name }), result.error);
    }
    setBusy(false);
    setAsking(null);
  };
  const toggle = async (job: AutomationJob, enabled: boolean) => {
    const result = await update(job.id, { enabled });
    if (!result.ok) failed(t('automation.saveFailed', { name: job.name }), result.error);
  };
  const add = isAdmin && (
    <Button variant="primary" icon={<PlusIcon className="size-4" />} onClick={() => setForm('new')}>
      {t('automation.new')}
    </Button>
  );

  return (
    <WithSidePanel onClose={() => setParams({}, { replace: true })} panel={open && { title: open.name, content: <JobDetails key={open.id} job={open} /> }}>
      <div className="mx-auto w-full max-w-[105rem] px-4 py-5 sm:px-6">
        <PageHeader title={t('nav.automation')} facts={t('automation.facts')} actions={jobs && jobs.length > 0 && add} />
        {!jobs && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} /> : <SkeletonRows rows={3} />)}
        {jobs?.length === 0 && (
          <EmptyState title={t('automation.none')} action={add}>
            {t('automation.noneHint')}
          </EmptyState>
        )}
        {jobs && jobs.length > 0 && (
          <DataTable
            label={t('nav.automation')}
            rows={jobs}
            rowId={(job) => job.id}
            rowHref={hrefOf}
            activeId={open?.id}
            sticky
            columns={[
              {
                id: 'name',
                header: t('automation.name'),
                phone: true,
                className: FILL,
                cell: (job) => (
                  <span className="flex min-w-0 items-center gap-2">
                    <RowLink to={hrefOf(job)} title={job.name}>{job.name}</RowLink>
                    {job.problem && <StatusBadge status="blocked" label={t('automation.cannotRun')} className="shrink-0" />}
                  </span>
                ),
              },
              { id: 'action', header: t('automation.columns.action'), className: 'whitespace-nowrap text-ink-2', cell: (job) => t(`automation.types.${job.type}`) },
              { id: 'age', header: t('automation.columns.age'), align: 'end', room: 'medium', className: 'tabular whitespace-nowrap', cell: (job) => t('automation.days', { count: job.config.daysOld }) },
              { id: 'schedule', header: t('automation.columns.schedule'), room: 'wide', className: 'whitespace-nowrap text-ink-2', cell: (job) => schedule(job.schedule) },
              { id: 'last', header: t('automation.columns.last'), align: 'end', room: 'medium', className: 'tabular text-ink-2', cell: (job) => (job.lastRun ? <Time at={job.lastRun} /> : '—') },
              {
                id: 'enabled',
                header: t('automation.enabled'),
                align: 'end',
                phone: true,
                cell: (job) => <Switch className="align-middle" aria-label={t('automation.enabledOf', { name: job.name })} checked={job.enabled} disabled={!isAdmin} onChange={(e) => void toggle(job, e.target.checked)} />,
              },
            ]}
            rowMenu={isAdmin ? (job) => (
              <Menu
                label={job.name}
                placement="bottom-end"
                trigger={(props) => (
                  <IconButton {...props} label={t('table.actionsFor', { name: job.name })}>
                    <EllipsisHorizontalIcon />
                  </IconButton>
                )}
                items={[
                  { id: 'run', label: t('automation.runNow'), disabled: !job.enabled, onSelect: () => setAsking({ job, action: 'run' }) },
                  { id: 'edit', label: t('editor.edit'), onSelect: () => setForm(job) },
                  { id: 'remove', label: t('automation.remove'), danger: true, onSelect: () => setAsking({ job, action: 'remove' }) },
                ]}
              />
            ) : undefined}
          />
        )}
      </div>
      <JobForm job={form} onClose={() => setForm(null)} onSave={async (job) => (await (form === 'new' || !form ? create(job) : update(form.id, job))).error} />
      <Dialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(asking?.action === 'run' ? 'automation.runTitle' : 'automation.removeTitle', { name: asking?.job.name })}
        description={asking && (asking.action === 'run' ? `${t('automation.runScope', { count: asking.job.config.daysOld })} ${t(`automation.effect.${asking.job.type}`)}` : t('automation.removeBody'))}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              {t('ui.cancel')}
            </Button>
            <Button variant={asking?.action === 'run' && asking.job.type === 'cleanup-specs' ? 'primary' : 'danger'} loading={busy} onClick={() => void confirm()}>
              {t(asking?.action === 'run' ? 'automation.runNow' : 'automation.remove')}
            </Button>
          </>
        }
      />
    </WithSidePanel>
  );
}
