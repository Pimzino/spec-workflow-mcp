import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

/** One tonal panel. Rows inside it are separated by hairlines, never boxed again. */
export function List({ className, ...rest }: ComponentProps<'ul'>) {
  return <ul {...rest} className={cn('divide-y divide-line overflow-hidden rounded-panel bg-paper', className)} />;
}

export const rowLink =
  'row-link font-medium after:absolute after:inset-0 focus-visible:shadow-none focus-visible:outline-none focus-visible:after:rounded-panel focus-visible:after:shadow-[inset_0_0_0_2px_var(--ink),inset_0_0_0_4px_var(--mark)]';

/** The whole row is clickable through one stretched link (`rowLink`), so there is a single tab stop. */
export function ListRow({ className, ...rest }: ComponentProps<'li'>) {
  return <li {...rest} className={cn('relative flex items-center gap-4 px-4 py-3 transition-colors duration-150 has-[a.row-link:hover]:bg-hover', className)} />;
}

export function Table({ label, head, children, className }: { label: string; head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-start [&_td]:border-b [&_td]:border-line [&_td]:py-3 [&_td]:pe-4 [&_th]:border-b [&_th]:border-line [&_th]:pe-4 [&_th]:pb-2 [&_th]:text-start [&_th]:text-[0.8125rem] [&_th]:font-medium [&_th]:text-ink-3">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th key={i} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
