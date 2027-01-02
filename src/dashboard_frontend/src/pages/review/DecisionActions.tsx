import { useEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useShortcuts } from '../../lib/useShortcuts';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';
import { useSharedState } from '../../lib/useStoredState';
import { noteKey } from './comments';
import type { Decision } from './useDecision';

interface Props {
  /** A reviewKey. The note is stored under it. */
  review: string;
  /** False until the document has been on screen for a moment. Until then nothing can be decided, only asked. */
  ready: boolean;
  commentCount: number;
  /** Without a text there is nothing to approve or to comment on. */
  rejectOnly?: boolean;
  sending: Decision | null;
  decide: (decision: Decision, note?: string) => Promise<boolean>;
  className?: string;
}

/** Approve leads until there are comments. Then asking for changes is the likely next step. */
export function DecisionActions({ review, ready, rejectOnly, commentCount, sending, decide, className }: Props) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Decision | null>(null);
  // Stays when the dialog is closed or the page is left
  const [note, setNote] = useSharedState(noteKey(review), '');

  const ask = setDialog;
  // Another text has come up behind the dialog. It has to be read first.
  useEffect(() => {
    if (!ready) setDialog(null);
  }, [ready]);
  const approve = () => (commentCount ? ask('approve') : ready && void decide('approve'));
  const send = async (decision: Decision) => {
    if (await decide(decision, note.trim())) setDialog(null);
  };
  useShortcuts(sending ? {} : { ...(!rejectOnly && { a: approve, r: () => ask('needs-revision') }), x: () => ask('reject') });

  const close = () => setDialog(null);
  const cancel = (
    <Button variant="ghost" onClick={close}>
      {t('ui.cancel')}
    </Button>
  );
  const busy = Boolean(sending);
  // Waiting for the text to be seen takes less than a second, so it does not change how the buttons look
  const waiting = busy ? undefined : 'disabled:opacity-100';
  const ignoreRepeat = (e: KeyboardEvent) => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  };

  return (
    <>
      <div role="group" aria-label={t('review.decision')} onKeyDown={ignoreRepeat} className={cn('flex shrink-0 items-center justify-end gap-2 max-md:flex-wrap', className)}>
        <Button variant="danger-quiet" disabled={busy} onClick={() => ask('reject')}>
          {t('review.reject')}
        </Button>
        {!rejectOnly && (
          <>
            <Button variant={commentCount ? 'primary' : 'secondary'} disabled={busy} onClick={() => ask('needs-revision')}>
              {t('review.requestChanges')}
              {commentCount > 0 && <span className="tabular rounded-[4px] bg-on-ink/20 px-1 text-xs">{commentCount}</span>}
            </Button>
            <Button variant={commentCount ? 'secondary' : 'primary'} loading={sending === 'approve'} disabled={busy || (!ready && !commentCount)} className={waiting} onClick={approve}>
              {t('review.approve')}
            </Button>
          </>
        )}
      </div>

      <Dialog
        guarded
        open={dialog === 'needs-revision'}
        onClose={close}
        title={t('review.requestChanges')}
        description={commentCount ? t('review.changesDialog.withComments', { count: commentCount }) : t('review.changesDialog.noComments')}
        footer={
          <>
            {cancel}
            <Button variant="primary" loading={sending === 'needs-revision'} disabled={!ready || (!commentCount && !note.trim())} onClick={() => void send('needs-revision')}>
              {t('review.changesDialog.send')}
            </Button>
          </>
        }
      >
        <Field label={commentCount ? t('review.changesDialog.optionalNote') : t('review.commentPlaceholder')}>
          {(props) => <Textarea {...props} value={note} onChange={(e) => setNote(() => e.target.value)} />}
        </Field>
      </Dialog>

      <Dialog
        guarded
        open={dialog === 'reject'}
        onClose={close}
        title={t('review.rejectDialog.title')}
        description={t('review.rejectDialog.body')}
        footer={
          <>
            {cancel}
            <Button variant="danger" loading={sending === 'reject'} disabled={!ready || !note.trim()} onClick={() => void send('reject')}>
              {t('review.reject')}
            </Button>
          </>
        }
      >
        {commentCount > 0 && <p className="mb-3">{t('review.commentsLost', { count: commentCount })}</p>}
        <Field label={t('review.rejectDialog.reason')}>{(props) => <Textarea {...props} value={note} onChange={(e) => setNote(() => e.target.value)} />}</Field>
      </Dialog>

      <Dialog
        guarded
        open={dialog === 'approve'}
        onClose={close}
        title={t('review.approveDialog.title', { count: commentCount })}
        description={t('review.approveDialog.body')}
        footer={
          <>
            <Button variant="ghost" loading={sending === 'approve'} disabled={!ready} onClick={() => void send('approve')}>
              {t('review.approveDialog.discard')}
            </Button>
            <Button variant="primary" disabled={!ready} onClick={() => void send('needs-revision')}>
              {t('review.requestChanges')}
            </Button>
          </>
        }
      />
    </>
  );
}
