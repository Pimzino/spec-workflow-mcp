import { useTranslation } from 'react-i18next';
import { Page, PageHeader } from '../../app/Page';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { ActivityTable } from './ActivityTable';
import { useActivity } from './useActivity';

export default function ActivityPage() {
  const { t } = useTranslation();
  const { data, error, refresh } = useActivity();
  return (
    <Page>
      <PageHeader title={t('nav.activity')} facts={data && t('activity.facts', { count: data.total })} />
      {!data && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={refresh} /> : <SkeletonRows rows={8} />)}
      {data?.total === 0 && <EmptyState title={t('activity.none')} />}
      {data && data.total > 0 && <ActivityTable events={data.events} />}
    </Page>
  );
}
