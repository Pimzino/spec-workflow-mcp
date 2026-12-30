import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRightIcon } from '@heroicons/react/24/outline';
import { approvalDoc } from '../../api/phases';
import type { Approval } from '../../api/types';
import { useTime } from '../../lib/time';
import { ListRow, rowLink } from '../../ui/List';

export function useKindLabel() {
  const { t } = useTranslation();
  return (approval: Approval) => {
    const target = approvalDoc(approval);
    if (target) return t(`phase.${target.doc}`);
    return approval.category === 'steering' ? t('reviews.kind.steering') : t('reviews.kind.other');
  };
}

export function ReviewRow({ approval, before }: { approval: Approval; before?: ReactNode }) {
  const kind = useKindLabel();
  const time = useTime();
  return (
    <ListRow data-testid={`approval-item-${approval.id}`}>
      {before}
      <div className="min-w-0 flex-1">
        <Link
          to={`/reviews/${encodeURIComponent(approval.id)}`}
          className={rowLink}
        >
          {approval.title}
        </Link>
        <div className="mt-0.5 truncate font-mono text-xs text-ink-3">
          <bdi dir="ltr">{approval.filePath?.replace(/^\.spec-workflow[\\/]/, '')}</bdi>
        </div>
      </div>
      <span className="hidden w-28 text-[0.8125rem] text-ink-2 sm:block">{kind(approval)}</span>
      {approval.createdAt && (
        <time dateTime={approval.createdAt} title={time.absolute(approval.createdAt)} className="shrink-0 text-end text-[0.8125rem] text-ink-3 sm:w-28">
          {time.relative(approval.createdAt)}
        </time>
      )}
      <ChevronRightIcon className="size-4 shrink-0 text-ink-3 rtl:rotate-180" aria-hidden />
    </ListRow>
  );
}
