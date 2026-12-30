import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { DOCS, specSteps } from '../../api/phases';
import type { DocName, SpecSummary, TaskStatus } from '../../api/types';
import { DataTable } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import { Facts, frame, Panel } from '../../ui/Panel';
import { Progress } from '../../ui/Progress';
import { StatusBadge, StatusDot } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';

interface Row {
  doc: DocName;
  exists: boolean;
  changed?: string;
}

/** The state of a spec at a glance: its documents, its tasks and where it lives. */
export function SpecOverview({ spec, archived, hrefOf }: { spec: SpecSummary; archived: boolean; hrefOf: (doc: DocName) => string }) {
  const { t, i18n } = useTranslation();
  const { approvals } = useApi();
  const steps = specSteps(spec, approvals);
  const rows: Row[] = DOCS.map((doc) => ({ doc, exists: Boolean(spec.phases?.[doc]?.exists), changed: spec.phases?.[doc]?.lastModified }));
  const progress = spec.taskProgress;
  const counts: [TaskStatus, number][] = progress
    ? [
        ['completed', progress.completed],
        ['in-progress', progress.inProgress ?? 0],
        ['blocked', progress.blocked ?? 0],
        ['pending', progress.pending ?? 0],
      ]
    : [];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-5">
        <Panel title={t('spec.documents')}>
          <DataTable
            label={t('spec.documents')}
            rows={rows}
            rowId={(row) => row.doc}
            rowHref={(row) => hrefOf(row.doc)}
            columns={[
              { id: 'doc', header: t('reviews.columns.document'), phone: true, className: 'w-1/2', cell: (row) => <RowLink to={hrefOf(row.doc)}>{t(`phase.${row.doc}`)}</RowLink> },
              { id: 'status', header: t('specs.columns.status'), phone: true, cell: (row) => <StatusBadge status={steps.find((step) => step.id === row.doc)!.status} /> },
              { id: 'changed', header: t('specs.columns.changed'), align: 'end', className: 'tabular text-ink-2', cell: (row) => (row.changed ? <Time at={row.changed} /> : '—') },
            ]}
          />
        </Panel>
        {progress && progress.total > 0 && (
          <Panel title={t('phase.tasks')}>
            <div className={`${frame} px-4 py-3`}>
              <div className="tabular mb-2 flex justify-between">
                <span>{t('phase.progress', { done: progress.completed, total: progress.total })}</span>
                <span className="text-ink-3">{new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(progress.completed / progress.total)}</span>
              </div>
              <Progress value={progress.completed} max={progress.total} label={t('specs.columns.progress')} />
              <ul className="tabular mt-3 flex flex-wrap gap-x-6 gap-y-1 text-ink-2">
                {counts.map(([status, count]) => (
                  <li key={status} className="flex items-center gap-1.5">
                    <StatusDot status={status} />
                    {t(`status.${status}`)}: {count}
                  </li>
                ))}
              </ul>
            </div>
          </Panel>
        )}
      </div>
      <Panel title={t('review.details')}>
        <div className={`${frame} px-4 py-3`}>
          <Facts
            items={[
              { label: t('specs.columns.folder'), value: <bdi dir="ltr" className="font-mono text-xs break-all">{`.spec-workflow/${archived ? 'archive/' : ''}specs/${spec.name}`}</bdi> },
              ...(spec.createdAt ? [{ label: t('spec.created'), value: <Time at={spec.createdAt} absolute className="tabular" /> }] : []),
              ...(spec.lastModified ? [{ label: t('specs.columns.changed'), value: <Time at={spec.lastModified} absolute className="tabular" /> }] : []),
            ]}
          />
        </div>
      </Panel>
    </div>
  );
}
