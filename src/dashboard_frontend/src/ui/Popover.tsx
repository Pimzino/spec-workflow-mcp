import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { place, type Placement } from './place';

export interface TriggerProps {
  popoverTarget: string;
  'aria-expanded': boolean;
  'aria-controls': string;
}

interface Props {
  trigger: (props: TriggerProps) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  placement?: Placement;
  label: string;
  role?: string;
  className?: string;
  testId?: string;
  onOpen?: (panel: HTMLElement) => void;
}

/** Native popover: the browser handles the top layer, outside clicks, Escape and focus return. */
export function Popover({ trigger, children, placement = 'bottom-start', label, role = 'dialog', className, testId, onOpen }: Props) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const reposition = useCallback(() => {
    const anchor = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`);
    if (ref.current && anchor) place(ref.current, anchor.getBoundingClientRect(), placement);
  }, [id, placement]);

  useEffect(() => {
    if (!open) return;
    reposition();
    if (ref.current) onOpen?.(ref.current);
    addEventListener('resize', reposition);
    addEventListener('scroll', reposition, true);
    return () => {
      removeEventListener('resize', reposition);
      removeEventListener('scroll', reposition, true);
    };
    // onOpen runs once per opening, not when the caller re-renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reposition]);

  const close = useCallback(() => ref.current?.hidePopover(), []);

  return (
    <>
      {trigger({ popoverTarget: id, 'aria-expanded': open, 'aria-controls': id })}
      <div
        ref={ref}
        id={id}
        popover="auto"
        role={role}
        aria-label={label}
        data-testid={testId}
        onToggle={(e) => setOpen(e.newState === 'open')}
        className={cn('floating', className)}
      >
        {open && (typeof children === 'function' ? children(close) : children)}
      </div>
    </>
  );
}
