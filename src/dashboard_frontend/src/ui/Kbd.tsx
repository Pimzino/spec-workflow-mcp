import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] bg-hover px-1 font-mono text-[0.6875rem] text-ink-2',
        className,
      )}
    >
      {children}
    </kbd>
  );
}
