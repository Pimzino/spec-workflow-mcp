import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { Input } from './Field';
import { place } from './place';

export interface ComboboxOption {
  value: string;
  label: string;
  hint?: string;
}

interface Props {
  options: ComboboxOption[];
  value: string | null;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  emptyText: string;
  className?: string;
}

/** A select you can type in. Follows the ARIA combobox pattern with a listbox popup. */
export function Combobox({ options, value, onChange, label, placeholder, emptyText, className }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const open = query !== null;
  const selected = options.find((o) => o.value === value);
  const needle = (query ?? '').trim().toLowerCase();
  const shown = needle ? options.filter((o) => `${o.label} ${o.value}`.toLowerCase().includes(needle)) : options;

  const show = () => {
    if (open) return;
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    list.current?.showPopover();
    requestAnimationFrame(() => {
      if (!list.current || !input.current) return;
      const box = input.current.getBoundingClientRect();
      list.current.style.minWidth = `${box.width}px`;
      place(list.current, box, 'bottom-start');
    });
  };
  const hide = () => {
    setQuery(null);
    if (list.current?.matches(':popover-open')) list.current.hidePopover();
  };
  const pick = (option: ComboboxOption | undefined) => {
    if (option) onChange(option.value);
    hide();
  };
  const move = (to: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, to));
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') open ? move(active + 1) : show();
    else if (e.key === 'ArrowUp') open ? move(active - 1) : show();
    else if (e.key === 'Enter' && open) pick(shown[active]);
    else if (e.key === 'Escape' && open) hide();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className={cn('relative', className)}>
      <Input
        ref={input}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={`${id}l`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}${active}` : undefined}
        placeholder={selected?.label ?? placeholder}
        value={query ?? selected?.label ?? ''}
        onClick={show}
        onChange={(e) => {
          show();
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        onBlur={hide}
        className="pe-9"
      />
      <ChevronDownIcon className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-ink-2" />
      <ul ref={list} id={`${id}l`} popover="manual" role="listbox" aria-label={label} className="floating p-1">
        {shown.map((option, i) => (
          <li
            key={option.value}
            id={`${id}${i}`}
            role="option"
            aria-selected={option.value === value}
            onPointerDown={(e) => {
              e.preventDefault();
              pick(option);
            }}
            onPointerMove={() => setActive(i)}
            className={cn('cursor-pointer rounded-control px-2.5 py-1.5', i === active && 'bg-hover')}
          >
            <span className={cn(option.value === value && 'font-semibold')}>{option.label}</span>
            {option.hint && <span className="ms-2 text-xs text-ink-3">{option.hint}</span>}
          </li>
        ))}
        {shown.length === 0 && <li className="px-2.5 py-1.5 text-ink-3">{emptyText}</li>}
      </ul>
    </div>
  );
}
