import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';

export type Status =
  | 'missing'
  | 'unreadable'
  | 'draft'
  | 'written'
  | 'in-review'
  | 'changes-requested'
  | 'approved'
  | 'rejected'
  | 'pending'
  | 'in-progress'
  | 'completed'
  | 'blocked';

/** One look for every status. The dot repeats what the text says, so colour never carries the meaning alone. */
export const STATUS_DOT: Record<Status, string> = {
  missing: 'border border-dashed border-edge',
  unreadable: 'bg-bad',
  draft: 'border border-ink-3',
  written: 'bg-ink-3',
  'in-review': 'bg-mark ring-1 ring-on-mark/60 dark:ring-0',
  'changes-requested': 'bg-warn',
  approved: 'bg-ok',
  rejected: 'bg-bad',
  pending: 'border border-ink-3',
  'in-progress': 'border-2 border-ink-2',
  completed: 'bg-ok',
  blocked: 'bg-bad',
};

export function StatusDot({ status, className }: { status: Status; className?: string }) {
  return <span aria-hidden className={cn('size-1.75 shrink-0 rounded-full', STATUS_DOT[status], className)} />;
}

/** `plain` drops the frame, for columns that hold nothing but statuses. */
export function StatusBadge({ status, label, plain, className }: { status: Status; label?: string; plain?: boolean; className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs whitespace-nowrap',
        !plain && 'h-5 rounded-[4px] border border-line bg-hover/60 px-1.5 text-ink',
        plain && (status === 'missing' ? 'text-ink-3' : 'text-ink-2'),
        className,
      )}
    >
      <StatusDot status={status} />
      {label ?? t(`status.${status}`)}
    </span>
  );
}

/** A small count. */
export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('tabular inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] bg-hover px-1 text-xs text-ink-2', className)}>
      {children}
    </span>
  );
}
