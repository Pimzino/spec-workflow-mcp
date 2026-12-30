import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDownIcon } from '@heroicons/react/16/solid';
import { approvalDoc } from '../../api/phases';
import type { Approval, DocumentSnapshot } from '../../api/types';
import { CopyButton } from '../../ui/CopyButton';
import { Facts } from '../../ui/Panel';
import { Badge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';
import { useReviewNames } from '../reviews/columns';

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <details open className="group/section border-b border-line">
      <summary className="flex h-10 list-none items-center gap-2 px-4 font-medium select-none hover:bg-hover focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
        {title}
        {count !== undefined && <Badge>{count}</Badge>}
        <ChevronDownIcon className="ms-auto size-4 -rotate-90 text-ink-3 transition-transform duration-150 group-open/section:rotate-0" aria-hidden />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

interface Props {
  approval?: Approval;
  filePath?: string;
  snapshots: DocumentSnapshot[];
  /** The version on screen. */
  version: number;
  change?: { version: number; added: number; removed: number };
  onCompare: (version: number) => void;
  commentCount: number;
  comments: ReactNode;
}

/** Facts, comments and history of the open review. */
export function Inspector({ approval, filePath, snapshots, version, change, onCompare, commentCount, comments }: Props) {
  const { t } = useTranslation();
  const names = useReviewNames();
  const path = approval?.filePath ?? filePath ?? '';
  const target = approval && approvalDoc(approval);
  const link = 'text-ink underline decoration-ink-3 underline-offset-2 hover:decoration-ink';
  const facts = [
    ...(approval ? [{ label: t('reviews.columns.type'), value: names.kind(approval) }] : []),
    ...(target
      ? [{ label: t('reviews.columns.spec'), value: <Link to={`/specs/${encodeURIComponent(target.spec)}`} className={`${link} block truncate`}>{names.spec(approval)}</Link> }]
      : []),
    {
      label: t('reviews.columns.file'),
      value: (
        <span className="flex items-center gap-1">
          <bdi dir="ltr" title={path} className="truncate font-mono text-xs">
            {path.split(/[\\/]/).pop()}
          </bdi>
          <CopyButton text={path} className="-my-1" />
        </span>
      ),
    },
    { label: t('review.version'), value: <span className="tabular">{version}</span> },
    ...(approval?.createdAt ? [{ label: t('reviews.columns.requested'), value: <Time at={approval.createdAt} absolute className="tabular" /> }] : []),
    ...(change && change.added + change.removed > 0
      ? [
          {
            label: t('review.changesSince', { version: change.version }),
            value: (
              <button type="button" onClick={() => onCompare(change.version)} className={`tabular ${link}`} aria-label={t('review.showChanges')}>
                <bdi dir="ltr">+{change.added} −{change.removed}</bdi>
              </button>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <Section title={t('review.details')}>
        <Facts items={facts} />
      </Section>
      <Section title={t('review.commentsTitle')} count={commentCount}>
        {comments}
      </Section>
      {snapshots.length > 0 && (
        <Section title={t('review.history')} count={snapshots.length}>
          <ol className="space-y-2">
            {snapshots.toReversed().map((s) => (
              <li key={s.version} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <span className="tabular">{t('diff.version', { n: s.version })}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {t(`diff.trigger.${s.trigger}`)} · <Time at={s.timestamp} />
                  </span>
                </span>
                <button type="button" onClick={() => onCompare(s.version)} className={`shrink-0 text-xs ${link}`}>
                  {t('review.compare')}
                </button>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}
