import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { Page, PageHeader } from '../../app/Page';
import { useStoredState } from '../../lib/useStoredState';
import { Checkbox, Select } from '../../ui/Field';
import { List } from '../../ui/List';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { BatchBar } from './BatchBar';
import { ReviewRow } from './ReviewRow';

export default function ReviewsPage() {
  const { t } = useTranslation();
  const { approvals, specs, loaded, error, reloadAll } = useApi();
  const [filter, setFilter] = useStoredState('swm:reviews:filter', 'all');
  const [sort, setSort] = useStoredState<'newest' | 'oldest'>('swm:reviews:sort', 'newest');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  const pending = useMemo(() => approvals.filter((a) => a.status === 'pending'), [approvals]);
  const groups = [...new Set(pending.flatMap((a) => a.categoryName ?? []))].sort();
  const active = groups.includes(filter) ? filter : 'all';
  const shown = pending
    .filter((a) => active === 'all' || a.categoryName === active)
    .sort((a, b) => (sort === 'newest' ? -1 : 1) * (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  // Only what is still on screen counts. A review that was decided elsewhere drops out by itself.
  const selected = shown.filter((a) => picked.has(a.id)).map((a) => a.id);

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const groupName = (name: string) =>
    name === 'steering' ? t('reviews.kind.steering') : (specs.find((s) => s.name === name)?.displayName ?? name);

  return (
    <Page>
      <PageHeader
        title={t('nav.reviews')}
        actions={
          pending.length > 1 && (
            <>
              <Select aria-label={t('reviews.filter')} value={active} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">{t('reviews.all')}</option>
                {groups.map((name) => (
                  <option key={name} value={name}>
                    {groupName(name)}
                  </option>
                ))}
              </Select>
              <Select aria-label={t('ui.sort')} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                <option value="newest">{t('reviews.newest')}</option>
                <option value="oldest">{t('reviews.oldest')}</option>
              </Select>
            </>
          )
        }
      >
        {t('reviews.subtitle')}
      </PageHeader>

      {!loaded && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={reloadAll} /> : <SkeletonRows />)}
      {loaded && shown.length === 0 && (
        <EmptyState title={t('reviews.empty')} command={t('reviews.emptyPrompt')}>
          {t('reviews.emptyHint')}
        </EmptyState>
      )}
      {shown.length > 0 && (
        <>
          {shown.length > 1 && (
            <label className="mb-1 inline-flex items-center gap-4 px-4 py-2 text-[0.8125rem] text-ink-2">
              <Checkbox
                checked={selected.length === shown.length}
                indeterminate={selected.length > 0 && selected.length < shown.length}
                onChange={(e) => setPicked(new Set(e.target.checked ? shown.map((a) => a.id) : []))}
              />
              {t('reviews.selectAll')}
            </label>
          )}
          <List>
            {shown.map((approval) => (
              <ReviewRow
                key={approval.id}
                approval={approval}
                before={
                  shown.length > 1 && (
                    <label className="touch relative z-10 -m-2 grid place-items-center p-2">
                      <Checkbox
                        checked={picked.has(approval.id)}
                        onChange={() => toggle(approval.id)}
                        aria-label={t('reviews.select', { title: approval.title })}
                      />
                    </label>
                  )
                }
              />
            ))}
          </List>
        </>
      )}
      <BatchBar ids={selected} onDone={() => setPicked(new Set())} />
    </Page>
  );
}
