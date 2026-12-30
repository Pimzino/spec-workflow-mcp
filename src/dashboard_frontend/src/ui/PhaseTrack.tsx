import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';
import { StatusDot, type Status } from './StatusBadge';

export type PhaseId = 'requirements' | 'design' | 'tasks' | 'build';

export interface PhaseStep {
  id: PhaseId;
  status: Status;
  /** Only for the build step. */
  progress?: { completed: number; total: number };
}

/** The phases as connected dots. A column next to it should name the current phase and its status in words. */
export function PhaseDots({ steps }: { steps: PhaseStep[] }) {
  const { t } = useTranslation();
  const text = steps.map(({ id, status }) => `${t(`phase.${id}`)}: ${t(`status.${status}`)}`).join('\n');
  return (
    <span role="img" aria-label={text.replaceAll('\n', ', ')} title={text} className="inline-flex items-center">
      {steps.map(({ id, status }, i) => (
        <span key={id} className={cn('inline-flex items-center', i > 0 && 'before:mx-0.5 before:h-px before:w-2.5 before:bg-edge/60')}>
          <StatusDot status={status} className="size-2" />
        </span>
      ))}
    </span>
  );
}
