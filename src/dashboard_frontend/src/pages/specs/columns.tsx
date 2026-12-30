import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { currentDocument, DOCS, specStatus, specSteps } from '../../api/phases';
import type { SpecSummary } from '../../api/types';
import { FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import type { Column } from '../../table/useTable';
import { PhaseDots } from '../../ui/PhaseTrack';
import { Progress } from '../../ui/Progress';
import { StatusBadge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';

export const specHref = (spec: SpecSummary, archived?: boolean) => `/specs/${encodeURIComponent(spec.name)}${archived ? '?archived=true' : ''}`;

export const share = ({ taskProgress: p }: SpecSummary) => (p?.total ? p.completed / p.total : 0);

export function useSpecColumns(archived = false): Record<string, Column<SpecSummary>> {
  const { t } = useTranslation();
  const { approvals } = useApi();
  return useMemo(() => {
    const phases = DOCS.map((doc, i): [string, Column<SpecSummary>] => [
      doc,
      {
        id: doc,
        header: t(`phase.${doc}`),
        optional: true,
        room: 'widest',
        sort: (s) => specSteps(s, approvals)[i]!.status,
        cell: (s) => <StatusBadge plain status={specSteps(s, approvals)[i]!.status} />,
      },
    ]);
    return {
      name: {
        id: 'name',
        header: t('specs.columns.name'),
        phone: true,
        className: FILL,
        sort: (s) => s.displayName,
        cell: (s) => (
          <RowLink to={specHref(s, archived)} title={s.displayName}>
            {s.displayName}
          </RowLink>
        ),
      },
      status: {
        id: 'status',
        header: t('specs.columns.status'),
        phone: true,
        sort: (s) => specStatus(s, approvals),
        cell: (s) => <StatusBadge status={specStatus(s, approvals)} />,
      },
      ...Object.fromEntries(phases),
      phases: { id: 'phases', header: t('specs.columns.phases'), room: 'short', cell: (s) => <PhaseDots steps={specSteps(s, approvals)} /> },
      current: {
        id: 'current',
        room: 'medium',
        header: t('specs.columns.current'),
        cell: (s) => {
          const doc = currentDocument(s, approvals);
          return doc ? t(`phase.${doc}`) : '—';
        },
        className: 'whitespace-nowrap text-ink-2',
      },
      progress: {
        id: 'progress',
        header: t('specs.columns.progress'),
        align: 'end',
        optional: true,
        sort: share,
        cell: (s) =>
          s.taskProgress?.total ? (
            <span className="tabular flex items-center justify-end gap-2.5">
              <Progress className="w-16 @max-[50rem]:hidden" value={s.taskProgress.completed} max={s.taskProgress.total} label={t('specs.columns.progress')} />
              <bdi dir="ltr" className="w-12 whitespace-nowrap">
                {s.taskProgress.completed} / {s.taskProgress.total}
              </bdi>
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
      },
      count: {
        id: 'count',
        header: t('specs.columns.progress'),
        align: 'end',
        className: 'tabular whitespace-nowrap',
        cell: (s) => (s.taskProgress?.total ? <bdi dir="ltr">{`${s.taskProgress.completed} / ${s.taskProgress.total}`}</bdi> : <span className="text-ink-3">—</span>),
      },
      changed: {
        id: 'changed',
        header: t('specs.columns.changed'),
        align: 'end',
        optional: true,
        sort: (s) => s.lastModified ?? '',
        cell: (s) => s.lastModified && <Time at={s.lastModified} />,
        className: 'tabular text-ink-2',
      },
      slug: { id: 'slug', header: t('specs.columns.folder'), optional: 'hidden', cell: (s) => s.name, className: 'max-w-60 truncate font-mono text-xs text-ink-3' },
    };
  }, [t, approvals, archived]);
}
