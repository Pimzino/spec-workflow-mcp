import { useEffect, useRef, type ReactNode } from 'react';
import { Kbd } from './Kbd';
import { place } from './place';

/** Repeats a visible-on-hover label. The wrapped control must carry its own accessible name. */
export function Tooltip({ text, shortcut, children }: { text: string; shortcut?: string; children: ReactNode }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(undefined);

  const hide = () => {
    clearTimeout(timer.current);
    if (tip.current?.matches(':popover-open')) tip.current.hidePopover();
  };
  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const anchor = wrap.current?.firstElementChild;
      if (!tip.current || !anchor?.isConnected) return;
      tip.current.showPopover();
      place(tip.current, anchor.getBoundingClientRect(), 'top');
    }, delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <span
      ref={wrap}
      className="contents"
      onPointerEnter={(e) => e.pointerType === 'mouse' && show(450)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => e.target.matches(':focus-visible') && show(0)}
      onBlur={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    >
      {children}
      <span ref={tip} popover="manual" aria-hidden className="tooltip">
        {text}
        {shortcut && <Kbd className="ms-2 bg-transparent text-inherit opacity-70">{shortcut}</Kbd>}
      </span>
    </span>
  );
}
