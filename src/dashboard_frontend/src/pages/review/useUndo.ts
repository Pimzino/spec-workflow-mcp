import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { BatchApprovalResult, Decisions } from '../../api/types';
import { useNotifications } from '../../notifications/NotificationProvider';

/**
 * Takes decisions back, and only those: a later one on the same review stays. `restore` runs for each that worked,
 * and `done` after that, with the new list. Says which did not work, and offers those again that still can.
 */
export function useUndo() {
  const { t } = useTranslation();
  const { approvalsUndoBatch, reloadAll } = useApi();
  const { toast } = useNotifications();

  return async function undo(decisions: Decisions, restore: (id: string) => void, done?: () => void): Promise<void> {
    const { data, error = '' } = await approvalsUndoBatch(decisions);
    const answers: BatchApprovalResult['failed'] = data?.failed ?? Object.keys(decisions).map((id) => ({ id, error }));
    // Open again already, such as by a try whose answer was lost. What the person wrote is still missing then.
    const isOpen = ({ reason }: { reason?: string }) => reason === 'open';
    const succeeded = [...(data?.succeeded ?? []), ...answers.filter(isOpen).map(({ id }) => id)];
    const failed = answers.filter((answer) => !isOpen(answer));
    succeeded.forEach(restore);
    if (failed.length) {
      const known: Partial<Record<string, string>> = { gone: t('review.notFound'), changed: t('review.decidedSince'), unrecorded: t('review.unrecorded'), busy: t('review.busy'), readOnly: t('review.readOnly') };
      const reasons = failed.map(({ reason, error: text }) => known[reason ?? ''] ?? text);
      const different = [...new Set(reasons)];
      const again = failed.filter(({ reason }) => reason !== 'changed' && reason !== 'gone').map(({ id }) => [id, decisions[id]]);
      toast({
        tone: 'error',
        message: succeeded.length ? t('reviews.batch.notUndone', { count: failed.length }) : t('review.undoFailed'),
        detail: different.map((text) => (different.length > 1 ? `${reasons.filter((reason) => reason === text).length}: ${text}` : text)).join('\n'),
        action: again.length ? { label: again.length < failed.length ? `${t('ui.undo')} (${again.length})` : t('ui.undo'), run: () => void undo(Object.fromEntries(again), restore, done) } : undefined,
      });
    }
    await reloadAll();
    if (succeeded.length) done?.();
  };
}
