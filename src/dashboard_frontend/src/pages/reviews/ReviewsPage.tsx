import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { useMay } from '../../api/AuthProvider';
import { waitingReviews } from '../../api/phases';
import type { Approval } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { useTime } from '../../lib/time';
import { DataTable } from '../../table/DataTable';
import { NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Filter } from '../../table/useTable';
import { ButtonLink } from '../../ui/Button';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { ReviewBulkActions } from './ReviewBulkActions';
import { reviewHref, useReviewColumns, useReviewNames } from './columns';

const rowId = (a: Approval) => a.id;

export default function ReviewsPage() {
  const { t } = useTranslation();
  const { projectId, approvals, loaded, error, reloadAll } = useApi();
  const mayDecide = useMay('reviewer');
  const time = useTime();
  const names = useReviewNames();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const waiting = useMemo(() => waitingReviews(approvals), [approvals]);

  const filters = useMemo<Filter<Approval>[]>(() => {
    const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
    return [
      { id: 'type', label: t('reviews.columns.type'), value: names.kind, options: unique(waiting.map(names.kind)).map((value) => ({ value, label: value })) },
      { id: 'spec', label: t('reviews.columns.spec'), value: (a) => a.categoryName, options: waiting.filter(names.spec).map((a) => ({ value: a.categoryName ?? '', label: names.spec(a) ?? '' })).filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i) },
    ];
  }, [t, names, waiting]);
  const table = useTable({
    name: 'reviews',
    projectId,
    rows: waiting,
    rowId,
    columns: useReviewColumns(),
    filters,
    search: (a) => `${a.title} ${a.filePath}`,
    defaultSort: '-age',
  });
  // Only what is still in the list counts. A review that was decided elsewhere drops out by itself.
  const selected = table.found.filter((a) => picked.has(a.id));
  const oldest = waiting[0];

  if (!loaded) return <Page>{error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={reloadAll} /> : <SkeletonRows rows={8} />}</Page>;
  return (
    <Page>
      <PageHeader
        title={t('nav.reviews')}
        facts={oldest ? t('reviews.facts', { count: waiting.length, age: time.duration(oldest.createdAt ?? '') }) : t('reviews.none')}
        actions={oldest && <ButtonLink variant="primary" to={reviewHref(oldest)}>{t('reviews.openOldest')}</ButtonLink>}
      />
      {waiting.length === 0 ? (
        <EmptyState title={t('reviews.empty')} command={t('reviews.emptyPrompt')}>
          {t('reviews.emptyHint')}
        </EmptyState>
      ) : (
        <>
          <Toolbar table={table} searchLabel={t('reviews.search')} />
          <ReviewBulkActions reviews={selected} onDone={() => setPicked(new Set())} />
          <DataTable
            label={t('nav.reviews')}
            columns={table.columns}
            rows={table.rows}
            rowId={rowId}
            rowHref={reviewHref}
            testId={(a) => `approval-item-${a.id}`}
            selection={mayDecide ? { ids: new Set(selected.map(rowId)), change: setPicked, label: (id) => t('table.select', { name: waiting.find((a) => a.id === id)?.title }) } : undefined}
            sort={table.sort}
            onSort={table.setSort}
            compact={table.compact}
            sticky
            empty={<NoResults table={table} />}
            footer={<Pager table={table} />}
          />
        </>
      )}
    </Page>
  );
}
