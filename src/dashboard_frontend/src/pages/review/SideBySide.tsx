import { useRef, type ReactNode } from 'react';

/** The markdown and the document next to each other. Scrolling one brings the other to the same paragraph. */
export function SideBySide({ left, right }: { left: ReactNode; right: ReactNode }) {
  const panes = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)] as const;
  const leader = useRef(0);

  const follow = (from: number) => {
    if (leader.current !== from) return;
    const source = panes[from]!.current;
    const target = panes[1 - from]!.current;
    if (!source || !target) return;
    const blocks = (pane: HTMLElement) =>
      [...pane.querySelectorAll<HTMLElement>('[data-b]')].map((el) => ({
        start: Number(el.dataset.b!.split('-')[0]),
        top: el.getBoundingClientRect().top - pane.getBoundingClientRect().top,
      }));
    const first = blocks(source).find((b) => b.top >= 0);
    const match = first && blocks(target).findLast((b) => b.start <= first.start);
    if (first && match) target.scrollTop += match.top - first.top;
  };

  return (
    <div className="grid divide-x divide-line md:grid-cols-2 rtl:divide-x-reverse">
      {[left, right].map((content, i) => (
        <div
          key={i}
          ref={panes[i]}
          tabIndex={0}
          onScroll={() => follow(i)}
          onPointerEnter={() => (leader.current = i)}
          onFocus={() => (leader.current = i)}
          className="h-[calc(100dvh-8.5rem)] min-h-80 overflow-y-auto px-6 py-6 focus-visible:-outline-offset-2 [&_.doc]:max-w-none"
        >
          {content}
        </div>
      ))}
    </div>
  );
}
