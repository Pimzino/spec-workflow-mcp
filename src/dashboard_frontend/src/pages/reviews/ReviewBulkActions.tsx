import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { useProjects } from '../../api/ProjectProvider';
import { useNotifications } from '../../notifications/NotificationProvider';
import { BulkBar } from '../../table/Toolbar';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';

type Action = 'approve' | 'reject';

export function ReviewBulkActions({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { t } = useTranslation();
  const { approvalsActionBatch, approvalsUndoBatch, reloadAll } = useApi();
  const { toast } = useNotifications();
  const { currentProject } = useProjects();
  const [asking, setAsking] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const count = ids.length;

  const undo = async (done: string[]) => {
    const result = await approvalsUndoBatch(done);
    if (!result.ok || result.data?.failed.length) toast({ tone: 'error', message: t('review.undoFailed'), detail: result.error });
    await reloadAll();
  };
  const run = async (action: Action) => {
    setBusy(true);
    const result = await approvalsActionBatch(ids, action, reason.trim() || 'Batch approved via dashboard');
    setBusy(false);
    setAsking(null);
    if (!result.ok || !result.data) return toast({ tone: 'error', message: t('review.sendFailed'), detail: result.error });
    const { succeeded, failed } = result.data;
    toast({
      tone: failed.length ? 'error' : action === 'approve' ? 'success' : 'info',
      message: t(action === 'approve' ? 'reviews.batch.approved' : 'reviews.batch.rejected', { count: succeeded.length }),
      detail: failed.length ? t('reviews.batch.failed', { count: failed.length }) : currentProject?.instances.length ? undefined : t('review.agentLater'),
      action: succeeded.length ? { label: t('ui.undo'), run: () => void undo(succeeded) } : undefined,
    });
    onDone();
    await reloadAll();
  };
  const ask = (action: Action) => {
    setReason('');
    setAsking(action);
  };

  return (
    <>
      <BulkBar count={count} onClear={onDone}>
        <Button variant="danger-quiet" onClick={() => ask('reject')}>
          {t('review.reject')}
        </Button>
        <Button variant="primary" onClick={() => ask('approve')}>
          {t('review.approve')}
        </Button>
      </BulkBar>
      <Dialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(asking === 'reject' ? 'reviews.batch.rejectTitle' : 'reviews.batch.approveTitle', { count })}
        description={t(asking === 'reject' ? 'review.rejectDialog.body' : 'reviews.batch.approveBody')}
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
          <Field label={t('review.rejectDialog.reason')}>{(props) => <Textarea {...props} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        )}
      </Dialog>
    </>
  );
}
