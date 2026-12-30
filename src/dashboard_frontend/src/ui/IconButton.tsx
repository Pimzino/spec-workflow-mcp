import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { Tooltip } from './Tooltip';

type Props = Omit<ComponentProps<'button'>, 'aria-label'> & {
  label: string;
  size?: 'sm' | 'md';
  /** Shown in the tooltip next to the label. */
  shortcut?: string;
};

export function IconButton({ label, size = 'md', shortcut, className, children, ...rest }: Props) {
  return (
    <Tooltip text={label} shortcut={shortcut}>
      <button
        type="button"
        {...rest}
        aria-label={label}
        className={cn(
          'touch relative inline-flex shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors duration-150',
          'hover:bg-hover hover:text-ink aria-expanded:bg-hover aria-pressed:bg-hover aria-pressed:text-ink disabled:pointer-events-none disabled:opacity-45',
          size === 'sm' ? 'size-6 [&>svg]:size-3.5' : 'size-8 [&>svg]:size-4',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}
