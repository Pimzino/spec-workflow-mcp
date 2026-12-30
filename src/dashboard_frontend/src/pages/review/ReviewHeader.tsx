import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';
import type { Approval } from '../../api/types';
import { useDocumentTitle } from '../../app/Page';
import { useTime } from '../../lib/time';
import { StatusBadge } from '../../ui/StatusBadge';
import { useKindLabel } from '../reviews/ReviewRow';

interface Props {
  approval?: Approval;
  filePath?: string;
  change?: { version: number; added: number; removed: number };
  onShowChanges: () => void;
}

export function ReviewHeader({ approval, filePath, change, onShowChanges }: Props) {
  const { t } = useTranslation();
  const time = useTime();
  const kind = useKindLabel();
  const title = approval?.title ?? filePath?.split(/[\\/]/).pop() ?? t('review.document');
  useDocumentTitle(title);
  return (
    <header className="mb-4">
      <Link to="/reviews" className="touch inline-flex sm:mb-2 items-center gap-1.5 text-[0.8125rem] text-ink-3 hover:text-ink">
        <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
        {t('nav.reviews')}
      </Link>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-2xl font-medium tracking-[-0.015em] text-balance">{title}</h1>
        {approval && <StatusBadge status="in-review" />}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.8125rem] text-ink-3">
        {approval && <span>{kind(approval)}</span>}
        {approval?.filePath && (
          <span dir="ltr" className="font-mono text-xs leading-5 break-all max-sm:hidden">
            {approval.filePath}
          </span>
        )}
        {approval?.createdAt && <time dateTime={approval.createdAt}>{t('review.sentAt', { time: time.relative(approval.createdAt) })}</time>}
      </p>
      {change && change.added + change.removed > 0 && (
        <p className="mt-2 text-ink-2">
          {t('review.changedSince', { version: change.version })}{' '}
          <span className="font-medium text-ok">{t('diff.added', { count: change.added })}</span>,{' '}
          <span className="font-medium text-bad">{t('diff.removed', { count: change.removed })}</span>.{' '}
          <button type="button" onClick={onShowChanges} className="font-medium text-ink underline underline-offset-3">
            {t('review.showChanges')}
          </button>
        </p>
      )}
    </header>
  );
}
