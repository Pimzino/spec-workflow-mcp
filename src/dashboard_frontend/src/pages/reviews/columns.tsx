import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { approvalDoc } from '../../api/phases';
import type { Approval } from '../../api/types';
import { useTime } from '../../lib/time';
import { FILL } from '../../table/DataTable';
import { RowLink } from '../../table/RowLink';
import type { Column } from '../../table/useTable';
import { StatusDot } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';

export const reviewHref = (a: Approval) => `/reviews/${encodeURIComponent(a.id)}`;

export function useReviewNames() {
  const { t } = useTranslation();
  const { specs } = useApi();
  return useMemo(() => {
    const titles = new Map(specs.map((s) => [s.name, s.displayName]));
    return {
      kind: (a: Approval) => {
        const target = approvalDoc(a);
        if (target) return t(`phase.${target.doc}`);
        return a.category === 'steering' ? t('reviews.kind.steering') : t('reviews.kind.other');
      },
      spec: (a: Approval) => (a.category === 'spec' && a.categoryName ? (titles.get(a.categoryName) ?? a.categoryName) : null),
    };
  }, [t, specs]);
}

export function useReviewColumns(): Column<Approval>[] {
  const { t, i18n } = useTranslation();
  const names = useReviewNames();
  const time = useTime();
  return useMemo(
    () => [
      {
        id: 'title',
        header: t('reviews.columns.document'),
        phone: true,
        className: FILL,
        sort: (a) => a.title,
        cell: (a) => (
          <span dir={i18n.dir()} className="flex items-center gap-2 max-md:items-start">
            <StatusDot status="in-review" className="max-md:mt-1.5" />
            <RowLink to={reviewHref(a)} title={a.title} dir="auto" className="truncate max-md:whitespace-normal">
              {a.title}
            </RowLink>
          </span>
        ),
      },
      { id: 'kind', header: t('reviews.columns.type'), sort: names.kind, cell: (a) => names.kind(a), optional: true, className: 'whitespace-nowrap text-ink-2' },
      {
        id: 'spec',
        header: t('reviews.columns.spec'),
        sort: (a) => names.spec(a) ?? '',
        cell: (a) => names.spec(a) ?? <span className="text-ink-3">—</span>,
        optional: true,
        className: 'max-w-64 truncate text-ink-2',
      },
      {
        id: 'file',
        header: t('reviews.columns.file'),
        cell: (a) => (
          <bdi dir="ltr" title={a.filePath}>
            {a.filePath?.replace(/^\.spec-workflow[\\/]/, '')}
          </bdi>
        ),
        optional: 'hidden',
        className: 'max-w-72 truncate font-mono text-xs text-ink-3',
      },
      {
        id: 'requested',
        room: 'wide',
        header: t('reviews.columns.requested'),
        sort: (a) => a.createdAt ?? '',
        cell: (a) => a.createdAt && <Time at={a.createdAt} absolute />,
        optional: true,
        className: 'whitespace-nowrap text-ink-2',
      },
      {
        id: 'age',
        header: t('reviews.columns.age'),
        align: 'end',
        phone: true,
        // The oldest request has the smallest date, so ascending dates mean descending ages
        sort: (a) => -Date.parse(a.createdAt ?? ''),
        cell: (a) => a.createdAt && time.duration(a.createdAt),
        className: 'tabular whitespace-nowrap',
      },
    ],
    [t, i18n, names, time],
  );
}
