import { useEffect, useId, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  after?: ReactNode;
  disabled?: boolean;
}

interface TabsProps<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** Prefix for tab and panel ids. The panel uses id `${idBase}-panel`. */
  idBase: string;
  className?: string;
}

export function Tabs<T extends string>({ items, value, onChange, label, idBase, className }: TabsProps<T>) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    const step = e.key === forward ? 1 : e.key === back ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const usable = items.filter((i) => !i.disabled);
    const next = usable[(usable.findIndex((i) => i.id === value) + step + usable.length) % usable.length];
    if (!next) return;
    onChange(next.id);
    document.getElementById(`${idBase}-${next.id}`)?.focus();
  };
  // On a phone the tabs scroll sideways, and the open one may start out of sight
  useEffect(() => {
    document.getElementById(`${idBase}-${value}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [idBase, value]);
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn('flex gap-6 overflow-x-auto border-b border-line', className)}>
      {items.map((item) => (
        <button
          key={item.id}
          id={`${idBase}-${item.id}`}
          type="button"
          role="tab"
          aria-selected={item.id === value}
          aria-controls={`${idBase}-panel`}
          tabIndex={item.id === value ? 0 : -1}
          disabled={item.disabled}
          onClick={() => onChange(item.id)}
          className={cn(
            'touch flex shrink-0 items-center gap-2 border-b-2 border-transparent py-2 font-medium whitespace-nowrap text-ink-3 transition-colors duration-150 hover:text-ink focus-visible:-outline-offset-2 disabled:opacity-45',
            item.id === value && 'border-ink text-ink',
          )}
        >
          {item.icon}
          {item.label}
          {item.after}
        </button>
      ))}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  items: { id: T; label: string; icon?: ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}

/** Radio inputs under the hood, so arrow keys and form semantics come for free. */
export function SegmentedControl<T extends string>({ items, value, onChange, label, className }: SegmentedProps<T>) {
  const name = useId();
  return (
    <fieldset className={cn('inline-flex shrink-0 rounded-control bg-well p-0.5', className)}>
      <legend className="sr-only">{label}</legend>
      {items.map((item) => (
        <label
          key={item.id}
          className={cn(
            'touch relative flex h-6.5 flex-1 items-center justify-center gap-1.5 rounded-[4px] px-2.5 text-sm font-medium whitespace-nowrap text-ink-3 transition-colors duration-150 hover:text-ink',
            'has-focus-visible:outline-2 has-focus-visible:outline-ring [&>svg]:size-4',
            item.id === value && 'bg-raised text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)]',
            item.disabled && 'pointer-events-none opacity-45',
          )}
        >
          <input
            type="radio"
            name={name}
            checked={item.id === value}
            disabled={item.disabled}
            onChange={() => onChange(item.id)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {item.icon}
          {item.label}
        </label>
      ))}
    </fieldset>
  );
}
