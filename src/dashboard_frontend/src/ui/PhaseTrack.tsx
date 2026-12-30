import { useTranslation } from 'react-i18next';
import { CheckIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import type { Status } from './StatusBadge';

export type PhaseId = 'requirements' | 'design' | 'tasks' | 'build';

export interface PhaseStep {
  id: PhaseId;
  status: Status;
  /** Only for the build step. */
  progress?: { completed: number; total: number };
}

const NODE: Partial<Record<Status, string>> = {
  missing: 'border-dashed border-edge',
  draft: 'border-ink-2',
  written: 'border-ink-2 bg-ink-2',
  'in-review': 'border-ink bg-mark',
  'changes-requested': 'border-warn bg-warn',
  approved: 'border-ok bg-ok text-paper',
  completed: 'border-ok bg-ok text-paper',
  'in-progress': 'border-ink-2',
};

function Ring({ completed, total }: { completed: number; total: number }) {
  const length = 2 * Math.PI * 6;
  return (
    <svg viewBox="0 0 16 16" className="size-4 -rotate-90 text-ink" aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" className="stroke-line" strokeWidth="3" />
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={`${(completed / total) * length} ${length}`} />
    </svg>
  );
}

function Node({ step }: { step: PhaseStep }) {
  const { status, progress } = step;
  if (status === 'in-progress' && progress?.total) return <Ring {...progress} />;
  return (
    <span className={cn('grid size-4 place-items-center rounded-full border-[1.5px]', NODE[status])}>
      {(status === 'approved' || status === 'completed') && <CheckIcon className="size-2.5 stroke-[3.5]" />}
    </span>
  );
}

/** Requirements, Design, Tasks, Build. Colour repeats what the words say, it never says it alone. */
export function PhaseTrack({ steps, className, namesAbove }: { steps: PhaseStep[]; className?: string; /** Set when a header row already names the columns from `sm` up. */ namesAbove?: boolean }) {
  const { t } = useTranslation();
  return (
    <ol className={cn('grid grid-cols-[1.35fr_1fr_1fr_1fr] sm:grid-cols-4', className)}>
      {steps.map((step, i) => (
        <li key={step.id} className="min-w-0">
          <div className="flex items-center" aria-hidden>
            <Node step={step} />
            {i < steps.length - 1 && <span className="mx-1.5 h-px flex-1 bg-line" />}
          </div>
          <div className={cn('mt-1.5 pe-1 text-xs font-medium sm:pe-2 sm:text-[0.8125rem]', namesAbove && 'sm:sr-only')}>{t(`phase.${step.id}`)}</div>
          <div
            className={cn(
              'pe-2 text-xs text-ink-3', namesAbove && 'sm:mt-1.5',
              step.status === 'in-review' && 'font-medium text-ink',
              step.status === 'changes-requested' && 'text-warn',
            )}
          >
            {step.progress?.total
              ? t('phase.progress', { done: step.progress.completed, total: step.progress.total })
              : t(`status.${step.status}`)}
          </div>
        </li>
      ))}
    </ol>
  );
}
