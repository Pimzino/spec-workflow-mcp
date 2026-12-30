import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { waitingReviews } from '../../api/phases';
import type { SpecSummary } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { ButtonLink } from '../../ui/Button';
import { List } from '../../ui/List';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { ReviewRow } from '../reviews/ReviewRow';
import { SpecColumns, SpecRow } from '../specs/SpecRow';
import { Activity } from './Activity';

const isFinished = ({ taskProgress: p }: SpecSummary) => Boolean(p?.total && p.completed >= p.total);

export function OverviewPage() {
  const { t } = useTranslation();
  const { approvals, specs, loaded, error, reloadAll } = useApi();
  const pending = waitingReviews(approvals);
  const active = specs
    .filter((s) => !isFinished(s))
    .sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''));
  const finished = specs.length - active.length;

  if (!loaded) {
    return <Page>{error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={reloadAll} /> : <SkeletonRows rows={5} />}</Page>;
  }
  return (
    <Page>
      <PageHeader
        tab={t('nav.overview')}
        title={pending.length ? t('overview.waiting', { count: pending.length }) : t('overview.clear')}
        actions={
          pending[0] && (
            <ButtonLink variant="primary" to={`/reviews/${encodeURIComponent(pending[0].id)}`}>
              {t('overview.start')}
            </ButtonLink>
          )
        }
      >
        {pending.length ? t('overview.waitingHint') : specs.length ? t('overview.clearHint') : undefined}
      </PageHeader>

      {pending.length > 0 && (
        <section aria-label={t('nav.reviews')} className="mb-10">
          <List>
            {pending.slice(0, 6).map((approval) => (
              <ReviewRow key={approval.id} approval={approval} />
            ))}
          </List>
          {pending.length > 6 && (
            <Link to="/reviews" className="mt-3 inline-block text-[0.8125rem] text-ink-3 hover:text-ink">
              {t('overview.showAll', { count: pending.length })}
            </Link>
          )}
        </section>
      )}

      <section className="mb-10">
        {active.length > 0 ? (
          <>
            <SpecColumns title={<h2 className="font-medium">{t('overview.activeSpecs')}</h2>} />
            <List>
              {active.slice(0, 6).map((spec) => (
                <SpecRow key={spec.name} spec={spec} approvals={approvals} />
              ))}
            </List>
          </>
        ) : (
          <EmptyState title={finished ? t('overview.allDone') : t('overview.noSpecs')} command={t('overview.specPrompt')}>
            {t('overview.specPromptHint')}
          </EmptyState>
        )}
        {specs.length > 0 && (
          <Link to="/specs" className="mt-3 inline-block text-[0.8125rem] text-ink-3 hover:text-ink">
            {t('overview.showAll', { count: specs.length })}
          </Link>
        )}
      </section>

      {(specs.length > 0 || approvals.length > 0) && (
        <section>
          <h2 className="mb-2 font-medium">{t('overview.activity')}</h2>
          <Activity />
        </section>
      )}
    </Page>
  );
}
