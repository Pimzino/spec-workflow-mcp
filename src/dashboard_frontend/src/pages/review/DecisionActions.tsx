import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShortcuts } from '../../lib/useShortcuts';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';
import type { Decision } from './useDecision';

interface Props {
  commentCount: number;
  sending: Decision | null;
  decide: (decision: Decision, note?: string) => Promise<boolean>;
  className?: string;
}

/** Approve leads until there are comments. Then asking for changes is the likely next step. */
export function DecisionActions({ commentCount, sending, decide, className }: Props) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Decision | null>(null);
  const [note, setNote] = useState('');

  const ask = (decision: Decision) => {
    setNote('');
    setDialog(decision);
  };
  const approve = () => (commentCount ? ask('approve') : void decide('approve'));
  const send = async (decision: Decision) => {
    if (await decide(decision, note.trim())) setDialog(null);
  };
  useShortcuts(sending ? {} : { a: approve, r: () => ask('needs-revision'), x: () => ask('reject') });

  const close = () => setDialog(null);
  const cancel = (
    <Button variant="ghost" onClick={close}>
      {t('ui.cancel')}
    </Button>
  );
  const busy = Boolean(sending);

  return (
    <>
      <div role="group" aria-label={t('review.decision')} className={cn('flex shrink-0 items-center justify-end gap-2 max-md:flex-wrap', className)}>
        <Button variant="danger-quiet" disabled={busy} onClick={() => ask('reject')}>
          {t('review.reject')}
        </Button>
        <Button variant={commentCount ? 'primary' : 'secondary'} disabled={busy} onClick={() => ask('needs-revision')}>
          {t('review.requestChanges')}
          {commentCount > 0 && <span className="tabular rounded-[4px] bg-on-ink/20 px-1 text-xs">{commentCount}</span>}
        </Button>
        <Button variant={commentCount ? 'secondary' : 'primary'} loading={sending === 'approve'} disabled={busy} onClick={approve}>
          {t('review.approve')}
        </Button>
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
        <Field label={t('review.rejectDialog.reason')}>{(props) => <Textarea {...props} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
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
