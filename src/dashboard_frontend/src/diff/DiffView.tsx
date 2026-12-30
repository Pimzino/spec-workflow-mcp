import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronUpDownIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { buildRows, countChanges, foldRows, type Row, type Side } from './model';

export type DiffLayout = 'split' | 'unified';

function Line({ side, kind, className }: { side?: Side; kind: 'same' | 'old' | 'new'; className?: string }) {
  const { t } = useTranslation();
  if (!side) return <div className={cn('bg-canvas/60', className)} aria-hidden />;
  return (
    <div
      className={cn(
        'grid min-w-0 grid-cols-[2.75rem_1rem_minmax(0,1fr)]',
        kind === 'old' && 'bg-bad-soft',
        kind === 'new' && 'bg-ok-soft',
        className,
      )}
    >
      <span className="pe-2 text-end text-ink-3 select-none">{side.line}</span>
      <span className="select-none" aria-hidden>
        {kind === 'old' ? '−' : kind === 'new' ? '+' : ''}
      </span>
      <span className="pe-3 break-words whitespace-pre-wrap">
        {kind !== 'same' && <span className="sr-only">{t(kind === 'old' ? 'diff.removedLine' : 'diff.addedLine')}</span>}
        {side.pieces.map((piece, i) =>
          piece.changed ? (
            <span key={i} className={cn('rounded-[3px]', kind === 'old' ? 'bg-(--bad-word)' : 'bg-(--ok-word)')}>
              {piece.text}
            </span>
          ) : (
            piece.text
          ),
        )}
      </span>
    </div>
  );
}

function Rows({ rows, layout }: { rows: Row[]; layout: DiffLayout }) {
  if (layout === 'split') {
    return rows.map((row, i) => (
      <div key={i} className="grid grid-cols-2">
        <Line side={row.old} kind={row.type === 'same' ? 'same' : 'old'} />
        <Line side={row.new} kind={row.type === 'same' ? 'same' : 'new'} className="border-s border-line" />
      </div>
    ));
  }
  // Unified: all removed lines of a change first, then the added ones.
  const out: React.ReactNode[] = [];
  for (let i = 0; i < rows.length; ) {
    if (rows[i]!.type === 'same') {
      out.push(<Line key={i} side={rows[i]!.new} kind="same" />);
      i++;
      continue;
    }
    let end = i;
    while (rows[end]?.type === 'change') end++;
    const part = rows.slice(i, end);
    const at = i;
    out.push(...part.flatMap((r, k) => (r.old ? <Line key={`o${at + k}`} side={r.old} kind="old" /> : [])));
    out.push(...part.flatMap((r, k) => (r.new ? <Line key={`n${at + k}`} side={r.new} kind="new" /> : [])));
    i = end;
  }
  return out;
}

export default function DiffView({ before, after, layout }: { before: string; after: string; layout: DiffLayout }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const rows = useMemo(() => buildRows(before, after), [before, after]);
  const { added, removed } = countChanges(rows);

  if (added + removed === 0) return <p className="p-6 text-ink-2">{t('diff.same')}</p>;
  return (
    <div>
      <p className="px-4 py-3 text-[0.8125rem]">
        <span className="font-medium text-ok">{t('diff.added', { count: added })}</span>
        <span className="ms-3 font-medium text-bad">{t('diff.removed', { count: removed })}</span>
      </p>
      <div dir="ltr" className="pb-3 [font-variant-ligatures:none] font-mono text-[0.8125rem] leading-[1.7]">
        {foldRows(rows).map((block, i) =>
          block.kind === 'rows' || open.has(block.id) ? (
            <Rows key={i} rows={block.rows} layout={layout} />
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => setOpen(new Set([...open, block.id]))}
              className="touch flex w-full items-center justify-center gap-2 bg-canvas py-1.5 font-sans text-[0.8125rem] text-ink-3 hover:text-ink focus-visible:-outline-offset-2"
            >
              <ChevronUpDownIcon className="size-4" aria-hidden />
              {t('diff.unfold', { count: block.rows.length })}
            </button>
          ),
        )}
      </div>
    </div>
  );
}
