import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DOCS, specSteps } from '../../api/phases';
import type { Approval, SpecSummary } from '../../api/types';
import { ListRow, rowLink } from '../../ui/List';
import { PhaseTrack } from '../../ui/PhaseTrack';

const PHASES = [...DOCS, 'build'];

/** Names the columns of the rows below. Hidden on phones, where each row names its own steps. */
export function SpecColumns({ title, after }: { title?: ReactNode; after?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="mb-2 flex items-baseline gap-6 pe-4">
      <div className="sm:w-56">{title}</div>
      <div aria-hidden className="hidden flex-1 grid-cols-4 text-[0.8125rem] text-ink-3 sm:grid">
        {PHASES.map((phase) => (
          <span key={phase}>{t(`phase.${phase}`)}</span>
        ))}
      </div>
      {after}
    </div>
  );
}

export function SpecRow({ spec, approvals, to, after }: { spec: SpecSummary; approvals: Approval[]; to?: string; after?: ReactNode }) {
  return (
    <ListRow data-testid={`spec-row-${spec.name}`} className="flex-col items-stretch gap-3 py-3.5 sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 pe-10 sm:w-52 sm:pe-0">
        <Link to={to ?? `/specs/${encodeURIComponent(spec.name)}`} className={rowLink}>
          {spec.displayName}
        </Link>
        <div className="truncate font-mono text-xs text-ink-3">{spec.name}</div>
      </div>
      <PhaseTrack steps={specSteps(spec, approvals)} className="flex-1" namesAbove />
      {after}
    </ListRow>
  );
}
