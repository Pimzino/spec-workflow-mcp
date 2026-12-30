import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { waitingReviews } from '../../api/phases';
import { cn } from '../../lib/cn';
import { useTime } from '../../lib/time';
import { reviewHref, useReviewNames } from '../reviews/columns';

/** The waiting reviews next to the one that is open, oldest first. */
export function ReviewQueue({ activeId }: { activeId: string }) {
  const { t } = useTranslation();
  const { approvals } = useApi();
  const names = useReviewNames();
  const time = useTime();
  const list = useRef<HTMLOListElement>(null);
  const waiting = waitingReviews(approvals);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);
  return (
    <nav aria-label={t('review.queue')} className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-4">
        <h2 className="font-medium">{t('review.queue')}</h2>
        <span className="tabular text-xs text-ink-3">{waiting.length}</span>
      </div>
      <ol ref={list} className="min-h-0 flex-1 overflow-y-auto">
        {waiting.map((a) => (
          <li key={a.id} className="border-b border-line">
            <Link
              to={reviewHref(a)}
              aria-current={a.id === activeId || undefined}
              title={a.title}
              className={cn('block px-4 py-2 hover:bg-hover focus-visible:-outline-offset-2', a.id === activeId && 'bg-hover')}
            >
              <span className={cn('line-clamp-2 leading-4.5', a.id === activeId ? 'font-medium' : 'text-ink-2')}>{a.title}</span>
              <span className="tabular mt-0.5 flex justify-between gap-2 text-xs text-ink-3">
                <span>{names.kind(a)}</span>
                {a.createdAt && <span>{time.duration(a.createdAt)}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
