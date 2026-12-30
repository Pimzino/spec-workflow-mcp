import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatBubbleLeftIcon } from '@heroicons/react/24/outline';
import { cn } from '../../lib/cn';
import { useShortcuts } from '../../lib/useShortcuts';
import { Markdown } from '../../markdown/Markdown';
import { selectedRange } from '../../markdown/selection';
import type { SourceMark, SourceRange } from '../../markdown/sourceMap';
import { SourceView } from '../../markdown/SourceView';
import { Button } from '../../ui/Button';
import { Kbd } from '../../ui/Kbd';
import { place } from '../../ui/place';
import { SideBySide } from './SideBySide';

interface Props {
  docRef: RefObject<HTMLElement | null>;
  source: string;
  marks: SourceMark[];
  view: 'document' | 'markdown' | 'side';
  activeId: string | null;
  assetUrl?: (path: string) => string;
  /** Leave out to make the document read-only. */
  onComment?: (range: SourceRange | null) => void;
  onActivate: (id: string) => void;
}

const parseBlock = (el: Element | null | undefined): SourceRange | null => {
  const [start, end] = (el?.getAttribute('data-b') ?? '').split('-').map(Number);
  return start !== undefined && end ? { start, end } : null;
};

export function ReviewDocument({ docRef, source, marks, view, activeId, assetUrl, onComment, onActivate }: Props) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState<{ range: SourceRange; box: DOMRect } | null>(null);
  const button = useRef<HTMLDivElement>(null);

  // React owns these nodes, so the active state is painted after each render instead of re-rendering the document.
  useEffect(() => {
    docRef.current?.querySelectorAll<HTMLElement>('[data-c]').forEach((el) => {
      el.toggleAttribute('data-active', el.dataset.c === activeId || el.dataset.c === 'draft');
    });
  });

  useEffect(() => {
    if (!onComment) return;
    let timer: number | undefined;
    const read = () => {
      const range = docRef.current && selectedRange(docRef.current, source);
      const box = range && getSelection()!.getRangeAt(0).getBoundingClientRect();
      setSelection(range && box && box.bottom > 0 && box.top < innerHeight ? { range, box } : null);
    };
    const onChange = () => {
      clearTimeout(timer);
      timer = window.setTimeout(read, 180);
    };
    document.addEventListener('selectionchange', onChange);
    addEventListener('scroll', onChange, { passive: true, capture: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
      removeEventListener('scroll', onChange, { capture: true });
    };
  }, [docRef, source, onComment]);

  useEffect(() => {
    // Phones show their own menu above a selection, so ours goes below.
    const placement = matchMedia('(pointer: coarse)').matches ? 'bottom-start' : 'top';
    if (selection && button.current) place(button.current, selection.box, placement);
  }, [selection]);

  const comment = (range: SourceRange | null) => {
    onComment?.(range);
    getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const move = (step: number) => {
    const blocks = [...(docRef.current?.querySelectorAll('[data-b]') ?? [])];
    const at = blocks.findIndex((b) => b.hasAttribute('data-cursor'));
    const visible = blocks.findIndex((b) => b.getBoundingClientRect().top > 100);
    const next = blocks[at < 0 ? Math.max(0, visible) : Math.max(0, Math.min(blocks.length - 1, at + step))];
    blocks[at]?.removeAttribute('data-cursor');
    next?.setAttribute('data-cursor', '');
    next?.scrollIntoView({ block: 'nearest' });
  };
  const cursor = () => docRef.current?.querySelector('[data-cursor]');
  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    Escape: () => cursor()?.removeAttribute('data-cursor'),
    ...(onComment && { c: () => comment(selection?.range ?? parseBlock(cursor())) }),
  });

  const rendered = (
    <div dir="auto" className="doc mx-auto">
      <Markdown source={source} marks={marks} assetUrl={assetUrl} commentable={Boolean(onComment)} />
    </div>
  );
  const raw = (
    <div className="mx-auto max-w-4xl">
      <SourceView source={source} marks={marks} />
    </div>
  );

  return (
    <>
      <article
        ref={docRef}
        data-commentable={onComment ? '' : undefined}
        aria-label={t('review.document')}
        className={cn('min-w-0', view !== 'side' && 'px-5 pt-6 pb-24 sm:px-8')}
        onClick={(e) => {
          const target = e.target as Element;
          if (target.closest('[data-comment-block]')) return comment(parseBlock(target.closest('[data-b]')));
          const id = target.closest<HTMLElement>('[data-c]')?.dataset.c;
          if (id && id !== 'draft' && getSelection()?.isCollapsed) onActivate(id);
        }}
        onKeyDown={(e) => {
          const id = (e.target as HTMLElement).dataset.c;
          if (e.key === 'Enter' && id) onActivate(id);
        }}
      >
        {view === 'document' && rendered}
        {view === 'markdown' && raw}
        {view === 'side' && <SideBySide left={raw} right={rendered} />}
      </article>
      {selection && (
        <div ref={button} className="fixed z-30 rounded-control bg-raised shadow-float">
          <Button
            variant="primary"
            icon={<ChatBubbleLeftIcon className="size-4" />}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => comment(selection.range)}
          >
            {t('review.comment')}
            <Kbd className="bg-transparent text-inherit opacity-70 pointer-coarse:hidden">c</Kbd>
          </Button>
        </div>
      )}
    </>
  );
}
