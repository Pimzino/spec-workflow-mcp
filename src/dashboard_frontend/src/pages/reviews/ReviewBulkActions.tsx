import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { useProjects } from '../../api/ProjectProvider';
import { useNotifications } from '../../notifications/NotificationProvider';
import { BulkBar } from '../../table/Toolbar';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';
import type { Approval, ReviewComment } from '../../api/types';
import { clearUnsent, readUnsent, restoreUnsent, reviewKey } from '../review/comments';
import { seenVersion } from '../review/useSeen';

type Action = 'approve' | 'reject';

interface Asking {
  action: Action;
  /** What the dialog names is what the decision applies to, also when the list changes behind it. */
  reviews: Approval[];
  /** Nobody knows which text these would be about, so they cannot be approved from here. */
  toOpen: Approval[];
  /** Written, but not sent. `review` is the reviewKey that it is stored under. */
  unsent: { id: string; review: string; written: ReviewComment[] }[];
}

const Titles = ({ reviews }: { reviews: Approval[] }) => (
  <ul className="mb-3 max-h-48 list-disc space-y-0.5 overflow-y-auto ps-5">
    {reviews.map((review) => (
      <li key={review.id} className="break-words">
        <bdi>{review.title}</bdi>
      </li>
    ))}
  </ul>
);

const WithReason = ({ reason, reviews = [] }: { reason: string; reviews?: Approval[] }) =>
  reviews.length > 0 && (
    <>
      <p className="mb-1.5">{reason}</p>
      <Titles reviews={reviews} />
    </>
  );

export function ReviewBulkActions({ reviews, onDone }: { reviews: Approval[]; onDone: () => void }) {
  const { t } = useTranslation();
  const { projectId, approvalsActionBatch, approvalsUndoBatch, reloadAll } = useApi();
  const { toast } = useNotifications();
  const { currentProject } = useProjects();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const count = asking?.reviews.length ?? reviews.length;
  const comments = asking?.unsent.flatMap(({ written }) => written).length ?? 0;

  const keyOf = (id: string) => reviewKey(projectId, id);
  /** What was read counts. For a document that was not opened, it is the one the list is about. */
  const versionOf = ({ id, version }: Approval) => seenVersion(keyOf(id)) ?? version ?? undefined;

  const undo = async (done: string[], unsent: Asking['unsent']) => {
    const result = await approvalsUndoBatch(done);
    if (!result.ok || result.data?.failed.length) toast({ tone: 'error', message: t('review.undoFailed'), detail: result.error });
    else for (const { review, written } of unsent) restoreUnsent(review, written);
    await reloadAll();
  };
  const run = async ({ action, reviews: chosen, unsent }: Asking) => {
    setBusy(true);
    const versions = Object.fromEntries(chosen.flatMap((review) => { const version = versionOf(review); return version === undefined ? [] : [[review.id, version]]; }));
    const result = await approvalsActionBatch(chosen.map((review) => review.id), action, reason.trim() || 'Batch approved via dashboard', versions);
    setBusy(false);
    setAsking(null);
    if (!result.ok || !result.data) return toast({ tone: 'error', message: t('review.sendFailed'), detail: result.error });
    const { succeeded, failed } = result.data;
    if (!failed.length) setReason('');
    const why = failed.map(({ id, reason: cause }) => {
      if (cause === 'changed') return t(seenVersion(keyOf(id)) ? 'review.changed' : 'reviews.batch.changed');
      return cause === 'missing' ? t('review.missing') : cause === 'decided' ? t('review.closed') : cause === 'unreadable' ? t('review.unreadable') : '';
    });
    const sent = unsent.filter(({ id }) => succeeded.includes(id));
    for (const { review } of sent) clearUnsent(review);
    toast({
      tone: failed.length ? 'error' : action === 'approve' ? 'success' : 'info',
      message: t(action === 'approve' ? 'reviews.batch.approved' : 'reviews.batch.rejected', { count: succeeded.length }),
      detail: failed.length ? [t('reviews.batch.failed', { count: failed.length }), ...new Set(why.filter(Boolean))].join(' · ') : currentProject?.instances.length ? undefined : t('review.agentLater'),
      action: succeeded.length ? { label: t('ui.undo'), run: () => void undo(succeeded, sent) } : undefined,
    });
    onDone();
    await reloadAll();
  };
  /** On approval, a person should know that there is nothing behind the request. */
  const isBare = (review: Approval) => asking?.action === 'approve' && versionOf(review) === '';
  const ask = (action: Action) => {
    const known = reviews.filter((review) => action === 'reject' || versionOf(review) !== undefined);
    const unsent = known.map(({ id }) => ({ id, review: keyOf(id), written: readUnsent(keyOf(id)) })).filter(({ written }) => written.length);
    setAsking({ action, reviews: known, toOpen: reviews.filter((review) => !known.includes(review)), unsent });
  };

  return (
    <>
      <BulkBar count={reviews.length} onClear={onDone}>
        <Button variant="danger-quiet" onClick={() => ask('reject')}>
          {t('review.reject')}
        </Button>
        <Button variant="primary" onClick={() => ask('approve')}>
          {t('review.approve')}
        </Button>
      </BulkBar>
      <Dialog
        guarded
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(asking?.action === 'reject' ? 'reviews.batch.rejectTitle' : 'reviews.batch.approveTitle', { count })}
        description={t(asking?.action === 'reject' ? 'review.rejectDialog.body' : 'reviews.batch.approveBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant={asking?.action === 'reject' ? 'danger' : 'primary'}
              loading={busy}
              disabled={!count || (asking?.action === 'reject' && !reason.trim())}
              onClick={() => asking && void run(asking)}
            >
              {t(asking?.action === 'reject' ? 'review.reject' : comments ? 'review.approveDialog.discard' : 'review.approve')}
            </Button>
          </>
        }
      >
        <Titles reviews={asking?.reviews.filter((review) => !isBare(review)) ?? []} />
        <WithReason reason={t('reviews.batch.withoutDocument')} reviews={asking?.reviews.filter(isBare)} />
        <WithReason reason={t('reviews.batch.tooLarge')} reviews={asking?.toOpen.filter((review) => review.unknown === 'too-large')} />
        <WithReason reason={t('reviews.batch.unreadable')} reviews={asking?.toOpen.filter((review) => review.unknown !== 'too-large')} />
        {comments > 0 && <p className="mb-3">{t('review.commentsLost', { count: comments })}</p>}
        {asking?.action === 'reject' && (
          <Field label={t('review.rejectDialog.reason')}>{(props) => <Textarea {...props} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        )}
      </Dialog>
    </>
  );
}
