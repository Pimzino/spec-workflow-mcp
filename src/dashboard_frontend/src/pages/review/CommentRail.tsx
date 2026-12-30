import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

interface Item {
  id: string;
  /** False for general comments. They stay at the top. */
  placed: boolean;
  node: ReactNode;
}

const GAP = 8;

/** Margin notes: every card sits next to its highlight and moves down only when the one above needs the room. */
export function CommentRail({ items, docRef, empty }: { items: Item[]; docRef: RefObject<HTMLElement | null>; empty: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const loose = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rail.current;
    const doc = docRef.current;
    if (!root || !doc) return;
    const cards = [...root.querySelectorAll<HTMLElement>('[data-note]')];
    const layout = () => {
      const top = root.getBoundingClientRect().top;
      let free = loose.current?.offsetHeight ? loose.current.offsetHeight + GAP : 0;
      for (const card of cards) {
        const mark = doc.querySelector(`[data-c="${CSS.escape(card.dataset.note ?? '')}"]`);
        const y = Math.max(free, mark ? mark.getBoundingClientRect().top - top - 10 : free);
        card.style.top = `${y}px`;
        free = y + card.offsetHeight + GAP;
      }
      root.style.minHeight = `${free}px`;
    };
    layout();
    const observer = new ResizeObserver(layout);
    [doc, loose.current, ...cards].forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  });

  return (
    <div ref={rail} className="relative">
      <div ref={loose} className="space-y-2">
        {items.filter((i) => !i.placed).map((i) => <div key={i.id}>{i.node}</div>)}
        {items.length === 0 && empty}
      </div>
      {items.filter((i) => i.placed).map((i) => (
        <div key={i.id} data-note={i.id} className="absolute inset-x-0 transition-[top] duration-150">
          {i.node}
        </div>
      ))}
    </div>
  );
}
