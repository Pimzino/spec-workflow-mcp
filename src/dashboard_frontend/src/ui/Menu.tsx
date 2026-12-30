import type { KeyboardEvent, ReactNode } from 'react';
import { CheckIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { Popover, type TriggerProps } from './Popover';
import type { Placement } from './place';

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Set on every item to make the menu a single choice. */
  checked?: boolean;
  onSelect: () => void;
}

interface Props {
  trigger: (props: TriggerProps) => ReactNode;
  items: MenuItem[];
  label: string;
  placement?: Placement;
}

const enabledItems = (panel: Element) => [...panel.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];

function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const items = enabledItems(e.currentTarget);
  const at = items.indexOf(document.activeElement as HTMLElement);
  let next: HTMLElement | undefined;
  if (e.key === 'ArrowDown') next = items[(at + 1) % items.length];
  else if (e.key === 'ArrowUp') next = items[(at - 1 + items.length) % items.length];
  else if (e.key === 'Home') next = items[0];
  else if (e.key === 'End') next = items.at(-1);
  else if (e.key.length === 1) {
    const letter = e.key.toLowerCase();
    next = [...items.slice(at + 1), ...items].find((i) => i.textContent?.trim().toLowerCase().startsWith(letter));
  }
  if (!next) return;
  e.preventDefault();
  next.focus();
}

export function Menu({ trigger, items, label, placement }: Props) {
  return (
    <Popover
      role="menu"
      label={label}
      placement={placement}
      trigger={trigger}
      className="min-w-48 p-1"
      onOpen={(panel) => (panel.querySelector<HTMLElement>('[aria-checked="true"]') ?? enabledItems(panel)[0])?.focus()}
    >
      {(close) => (
        <div role="none" onKeyDown={moveFocus}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              disabled={item.disabled}
              tabIndex={-1}
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={cn(
                'touch flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-start hover:bg-hover focus:bg-hover focus:shadow-none focus:outline-none disabled:opacity-45',
                item.danger && 'text-bad',
              )}
            >
              {item.icon && <span className="[&>svg]:size-4">{item.icon}</span>}
              <span className="flex-1">{item.label}</span>
              {item.hint && <span className="text-xs text-ink-3">{item.hint}</span>}
              {item.checked && <CheckIcon className="size-4" />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}
