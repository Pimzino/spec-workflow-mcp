import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { DOCS, specSteps } from '../../api/phases';
import type { Approval, SpecSummary } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { ButtonLink } from '../../ui/Button';
import { List, ListRow, rowLink } from '../../ui/List';
import { PhaseTrack } from '../../ui/PhaseTrack';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { ReviewRow } from '../reviews/ReviewRow';
import { Activity } from './Activity';

function Section({ title, head, children }: { title: string; head?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-10">
      <div className="mb-2 flex items-baseline gap-6 px-4">
        <h2 className="font-medium sm:w-52">{title}</h2>
        {head}
      </div>
      {children}
    </section>
  );
}

function SpecRow({ spec, approvals }: { spec: SpecSummary; approvals: Approval[] }) {
  return (
    <ListRow className="flex-col items-stretch gap-3 py-3.5 sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 sm:w-52">
        <Link
          to={`/specs/${encodeURIComponent(spec.name)}`}
          className={rowLink}
        >
          {spec.displayName}
        </Link>
        <div className="truncate font-mono text-xs text-ink-3">{spec.name}</div>
      </div>
      <PhaseTrack steps={specSteps(spec, approvals)} className="flex-1" namesAbove />
    </ListRow>
  );
}

const PHASES = [...DOCS, 'build'];
const isFinished = ({ taskProgress: p }: SpecSummary) => Boolean(p?.total && p.completed >= p.total);

export function OverviewPage() {
  const { t } = useTranslation();
  const { approvals, specs, loaded, error, reloadAll } = useApi();
  // Oldest first: that one has kept the agent waiting the longest.
  const pending = approvals
    .filter((a) => a.status === 'pending')
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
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
            <Link to="/reviews" className="mt-3 inline-block px-4 text-[0.8125rem] text-ink-3 hover:text-ink">
              {t('overview.allReviews', { count: pending.length })}
            </Link>
          )}
        </section>
      )}

      <Section
        title={t('overview.activeSpecs')}
        head={
          active.length > 0 && (
            <div aria-hidden className="hidden flex-1 grid-cols-4 text-[0.8125rem] text-ink-3 sm:grid">
              {PHASES.map((phase) => (
                <span key={phase}>{t(`phase.${phase}`)}</span>
              ))}
            </div>
          )
        }
      >
        {active.length > 0 ? (
          <List>
            {active.slice(0, 6).map((spec) => (
              <SpecRow key={spec.name} spec={spec} approvals={approvals} />
            ))}
          </List>
        ) : (
          <EmptyState
            title={finished ? t('overview.allDone', { count: finished }) : t('overview.noSpecs')}
            command={t('overview.specPrompt')}
          >
            {t('overview.specPromptHint')}
          </EmptyState>
        )}
      </Section>

      {specs.length > 0 && (
        <Link to="/specs" className="-mt-7 mb-10 block w-fit px-4 text-[0.8125rem] text-ink-3 hover:text-ink">
          {t('overview.allSpecs', { count: specs.length })}
        </Link>
      )}

      {(specs.length > 0 || approvals.length > 0) && (
        <Section title={t('overview.activity')}>
          <Activity />
        </Section>
      )}
    </Page>
  );
}
