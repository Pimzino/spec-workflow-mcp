import type { ComponentType, SVGProps } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUturnLeftIcon,
  CheckCircleIcon,
  DocumentTextIcon,
  EyeIcon,
  MinusIcon,
  NoSymbolIcon,
  PencilIcon,
  PlayCircleIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';

export type Status =
  | 'missing'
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

interface Look {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  className: string;
}

export const STATUS_LOOK: Record<Status, Look> = {
  missing: { icon: MinusIcon, className: 'text-ink-3' },
  draft: { icon: PencilIcon, className: 'text-ink-2' },
  written: { icon: DocumentTextIcon, className: 'text-ink-2' },
  // The only filled status. It is the one that needs the reader.
  'in-review': { icon: EyeIcon, className: 'bg-mark text-on-mark' },
  'changes-requested': { icon: ArrowUturnLeftIcon, className: 'text-warn' },
  approved: { icon: CheckCircleIcon, className: 'text-ok' },
  rejected: { icon: XCircleIcon, className: 'text-bad' },
  pending: { icon: MinusIcon, className: 'text-ink-3' },
  'in-progress': { icon: PlayCircleIcon, className: 'text-ink' },
  completed: { icon: CheckCircleIcon, className: 'text-ok' },
  blocked: { icon: NoSymbolIcon, className: 'text-warn' },
};

export function StatusBadge({ status, label, className }: { status: Status; label?: string; className?: string }) {
  const { t } = useTranslation();
  const { icon: Icon, className: look } = STATUS_LOOK[status];
  return (
    <span className={cn('inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-hover ps-1.5 pe-2.5 text-xs font-medium whitespace-nowrap', look, className)}>
      <Icon className="size-4" aria-hidden />
      {label ?? t(`status.${status}`)}
    </span>
  );
}

/** A small count or word. `needsYou` paints it with the highlighter. */
export function Badge({ children, needsYou, className }: { children: React.ReactNode; needsYou?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium',
        needsYou ? 'bg-mark text-on-mark' : 'bg-hover text-ink-2',
        className,
      )}
    >
      {children}
    </span>
  );
}
