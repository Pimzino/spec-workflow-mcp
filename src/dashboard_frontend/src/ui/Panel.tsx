import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../lib/cn';

/** A titled region. The title sits outside the frame, so frames never nest. */
export function Panel({ title, link, children, className }: { title: string; link?: { to: string; label: string }; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-2 flex h-5 items-center justify-between gap-4">
        <h2 className="font-medium">{title}</h2>
        {link && (
          <Link to={link.to} className="text-xs text-ink-3 hover:text-ink">
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export const frame = 'overflow-clip rounded-panel border border-line bg-paper';

/** Label and value pairs. */
export function Facts({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5', className)}>
      {items.map(({ label, value }) => (
        <div key={label} className="contents">
          <dt className="text-ink-3">{label}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
