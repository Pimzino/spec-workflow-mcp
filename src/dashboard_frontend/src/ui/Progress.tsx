import { cn } from '../lib/cn';

export function Progress({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const done = max > 0 && value >= max;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={cn('h-1 overflow-hidden rounded-full bg-line', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-150', done ? 'bg-ok' : 'bg-ink')}
        style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }}
      />
    </div>
  );
}
