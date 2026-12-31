import { useEffect, useRef, type ReactNode } from 'react';
import { Kbd } from './Kbd';
import { place, placeExplanation, watchScroll } from './place';

interface Props {
  text: string;
  shortcut?: string;
  /** For a text that explains one choice of a group. The control points to it with `aria-describedby`. */
  id?: string;
  children: ReactNode;
}

/** Repeats a label, or explains a choice. The wrapped control must carry its own accessible name. */
export function Tooltip({ text, shortcut, id, children }: Props) {
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(undefined);
  const unwatch = useRef<() => void>(undefined);

  const hide = () => {
    clearTimeout(timer.current);
    unwatch.current?.();
    if (tip.current?.matches(':popover-open')) tip.current.hidePopover();
  };
  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const anchor = wrap.current?.firstElementChild;
      if (!tip.current || !anchor?.isConnected) return;
      tip.current.showPopover();
      if (id) placeExplanation(tip.current, anchor);
      else place(tip.current, anchor.getBoundingClientRect(), 'top');
      unwatch.current?.();
      unwatch.current = watchScroll(anchor, hide);
    }, delay);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      unwatch.current?.();
    },
    [],
  );

  return (
    <span
      ref={wrap}
      className="contents"
      onPointerEnter={(e) => e.pointerType === 'mouse' && show(450)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => e.target.matches(':focus-visible') && show(0)}
      onBlur={hide}
      onClick={hide}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // The first Escape only puts the explanation away, not the panel around it
        if (id && tip.current?.matches(':popover-open')) {
          e.preventDefault();
          e.stopPropagation();
        }
        hide();
      }}
    >
      {children}
      <span ref={tip} id={id} popover="manual" aria-hidden className="tooltip">
        {text}
        {shortcut && <Kbd className="ms-2 bg-transparent text-inherit opacity-70">{shortcut}</Kbd>}
      </span>
    </span>
  );
}
