import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { useNotifications } from '../../notifications/NotificationProvider';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';

type Action = 'approve' | 'reject';

export function BatchBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { t } = useTranslation();
  const { approvalsActionBatch, approvalsUndoBatch, reloadAll } = useApi();
  const { toast } = useNotifications();
  const [asking, setAsking] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const undo = async (done: string[]) => {
    const result = await approvalsUndoBatch(done);
    if (!result.ok || result.data?.failed.length) toast({ tone: 'error', message: t('review.undoFailed'), detail: result.error });
    await reloadAll();
  };
  const run = async (action: Action) => {
    setBusy(true);
    const result = await approvalsActionBatch(ids, action, reason.trim() || `Batch ${action === 'approve' ? 'approved' : 'rejected'} via dashboard`);
    setBusy(false);
    setAsking(null);
    if (!result.ok || !result.data) {
      toast({ tone: 'error', message: t('review.sendFailed'), detail: result.error });
      return;
    }
    const { succeeded, failed } = result.data;
    toast({
      tone: failed.length ? 'error' : action === 'approve' ? 'success' : 'info',
      message: t(action === 'approve' ? 'reviews.batch.approved' : 'reviews.batch.rejected', { count: succeeded.length }),
      detail: failed.length ? t('reviews.batch.failed', { count: failed.length }) : undefined,
      action: succeeded.length ? { label: t('ui.undo'), run: () => void undo(succeeded) } : undefined,
    });
    onDone();
    await reloadAll();
  };

  const count = ids.length;
  if (!count && !asking) return null;
  return (
    <>
      <div className="sticky bottom-5 z-20 mt-6 flex justify-center">
        <div role="group" aria-label={t('reviews.batch.label')} className="flex flex-wrap items-center gap-2 rounded-sheet bg-raised p-2.5 shadow-float">
          <span className="px-2 font-medium" role="status">
            {t('reviews.batch.selected', { count })}
          </span>
          <Button variant="ghost" onClick={onDone}>
            {t('reviews.batch.clear')}
          </Button>
          <Button
            variant="danger-quiet"
            onClick={() => {
              setReason('');
              setAsking('reject');
            }}
          >
            {t('review.reject')}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => (count > 5 ? setAsking('approve') : void run('approve'))}>
            {t('review.approve')}
          </Button>
        </div>
      </div>
      <Dialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(asking === 'reject' ? 'reviews.batch.rejectTitle' : 'reviews.batch.approveTitle', { count })}
        description={asking === 'reject' ? t('review.rejectDialog.body') : t('reviews.batch.approveBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant={asking === 'reject' ? 'danger' : 'primary'}
              loading={busy}
              disabled={asking === 'reject' && !reason.trim()}
              onClick={() => asking && void run(asking)}
            >
              {t(asking === 'reject' ? 'review.reject' : 'review.approve')}
            </Button>
          </>
        }
      >
        {asking === 'reject' && (
          <Field label={t('review.rejectDialog.reason')}>
            {(props) => <Textarea {...props} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        )}
      </Dialog>
    </>
  );
}
