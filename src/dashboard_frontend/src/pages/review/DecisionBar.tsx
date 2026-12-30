import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatBubbleLeftRightIcon, PlusIcon } from '@heroicons/react/24/outline';
import { cn } from '../../lib/cn';
import { useShortcuts } from '../../lib/useShortcuts';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';
import type { Decision } from './useDecision';

interface Props {
  commentCount: number;
  sending: Decision | null;
  decide: (decision: Decision, note?: string) => Promise<boolean>;
  onAddGeneral: () => void;
  /** Set when there is no room for the comments rail. */
  onShowComments?: () => void;
  className?: string;
}

export function DecisionBar({ commentCount, sending, decide, onAddGeneral, onShowComments, className }: Props) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Decision | null>(null);
  const [note, setNote] = useState('');

  const ask = (decision: Decision) => {
    setNote('');
    setDialog(decision);
  };
  const approve = () => (commentCount ? ask('approve') : void decide('approve'));
  const requestChanges = () => ask('needs-revision');
  const send = async (decision: Decision) => {
    if (await decide(decision, note.trim())) setDialog(null);
  };
  useShortcuts(sending ? {} : { a: approve, r: requestChanges, x: () => ask('reject') });

  const close = () => setDialog(null);
  const cancel = (
    <Button variant="ghost" onClick={close}>
      {t('ui.cancel')}
    </Button>
  );

  return (
    <>
      <div className={cn('pointer-events-none sticky bottom-0 z-20 mt-8 pb-3 sm:pb-5', className)}>
        <div
          role="group"
          aria-label={t('review.decision')}
          className="pointer-events-auto mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-sheet bg-raised p-2 shadow-float max-sm:[&_button]:px-2.5 sm:p-2.5"
        >
          {onShowComments ? (
            <Button variant="ghost" icon={<ChatBubbleLeftRightIcon className="size-4" />} onClick={onShowComments}>
              <span className="max-sm:sr-only">{commentCount ? t('review.comments', { count: commentCount }) : t('review.commentsTitle')}</span>
              {commentCount > 0 && <span aria-hidden className="sm:hidden">{commentCount}</span>}
            </Button>
          ) : (
            <Button variant="ghost" icon={<PlusIcon className="size-4" />} onClick={onAddGeneral}>
              {t('review.addGeneral')}
            </Button>
          )}
          <div className="flex flex-1 flex-wrap justify-end gap-2 max-sm:gap-1.5">
            <Button variant="danger-quiet" disabled={Boolean(sending)} onClick={() => ask('reject')}>
              {t('review.reject')}
            </Button>
            <Button variant={commentCount ? 'primary' : 'secondary'} disabled={Boolean(sending)} onClick={requestChanges}>
              {t('review.requestChanges')}
              {commentCount > 0 && <span className="rounded-full bg-on-ink/20 px-1.5 text-xs">{commentCount}</span>}
            </Button>
            <Button variant={commentCount ? 'secondary' : 'primary'} loading={sending === 'approve'} disabled={Boolean(sending)} onClick={approve}>
              {t('review.approve')}
            </Button>
          </div>
        </div>
      </div>

      <Dialog
        open={dialog === 'needs-revision'}
        onClose={close}
        title={t('review.requestChanges')}
        description={commentCount ? t('review.changesDialog.withComments', { count: commentCount }) : t('review.changesDialog.noComments')}
        footer={
          <>
            {cancel}
            <Button variant="primary" loading={sending === 'needs-revision'} disabled={!commentCount && !note.trim()} onClick={() => void send('needs-revision')}>
              {t('review.changesDialog.send')}
            </Button>
          </>
        }
      >
        <Field label={commentCount ? t('review.changesDialog.optionalNote') : t('review.commentPlaceholder')}>
          {(props) => <Textarea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </Dialog>

      <Dialog
        open={dialog === 'reject'}
        onClose={close}
        title={t('review.rejectDialog.title')}
        description={t('review.rejectDialog.body')}
        footer={
          <>
            {cancel}
            <Button variant="danger" loading={sending === 'reject'} disabled={!note.trim()} onClick={() => void send('reject')}>
              {t('review.reject')}
            </Button>
          </>
        }
      >
        <Field label={t('review.rejectDialog.reason')}>
          {(props) => <Textarea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </Dialog>

      <Dialog
        open={dialog === 'approve'}
        onClose={close}
        title={t('review.approveDialog.title', { count: commentCount })}
        description={t('review.approveDialog.body')}
        footer={
          <>
            <Button variant="ghost" loading={sending === 'approve'} onClick={() => void send('approve')}>
              {t('review.approveDialog.discard')}
            </Button>
            <Button variant="primary" onClick={() => void send('needs-revision')}>
              {t('review.requestChanges')}
            </Button>
          </>
        }
      />
    </>
  );
}
