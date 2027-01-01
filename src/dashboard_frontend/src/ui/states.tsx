import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';
import { Button } from './Button';
import { CopyButton } from './CopyButton';

interface EmptyProps {
  title: string;
  children?: ReactNode;
  /** Something to paste into an agent or a terminal. */
  command?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ title, children, command, action, className }: EmptyProps) {
  return (
    <div className={cn('rounded-panel border border-line bg-paper p-5', className)}>
      <h3 className="text-base font-medium">{title}</h3>
      {children && <div className="mt-1 text-ink-2">{children}</div>}
      {command && <Command text={command} className="mt-4" />}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Command({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2 rounded-control bg-canvas py-1 ps-3 pe-1', className)}>
      <code className="min-w-0 flex-1 overflow-x-auto py-1 font-mono text-sm whitespace-nowrap">{text}</code>
      <CopyButton text={text} />
    </div>
  );
}

/** For commands that must be read in full on a phone. */
export function WrappedCommand({ text, what, label }: { text: string; what: string; label?: string }) {
  return (
    <div dir="ltr" className="flex items-start gap-2 rounded-control bg-hover py-1.5 ps-3 pe-1.5">
      <code className="min-w-0 flex-1 py-1 font-mono text-sm break-words">{text}</code>
      <CopyButton text={text} what={what} label={label} />
    </div>
  );
}

export function ErrorState({ title, detail, onRetry }: { title: string; detail?: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="rounded-panel border border-line bg-paper p-5">
      <h3 className="text-base font-medium text-bad">{title}</h3>
      {detail && <p className="mt-1 break-words text-ink-2">{detail}</p>}
      {onRetry && (
        <Button className="mt-4" onClick={onRetry}>
          {t('ui.retry')}
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton h-4', className)} />;
}

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="space-y-7 rounded-panel border border-line bg-paper p-4">
      <span className="sr-only">{t('ui.loading')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="w-1/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}
