import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../api/ApiProvider';
import { useProjects } from '../../api/ProjectProvider';
import { waitingReviews } from '../../api/phases';
import type { Approval, ReviewComment } from '../../api/types';
import { feedbackSummary } from '../../lib/feedback';
import { clearStored, writeStored } from '../../lib/useStoredState';
import { useNotifications } from '../../notifications/NotificationProvider';
import { createComment, noteKey, replaceUnsent, reviewKey } from './comments';

export type Decision = 'approve' | 'needs-revision' | 'reject';

interface Options {
  approval: Approval | undefined;
  /** Names the text on screen. The server decides about that text only. */
  version: string | undefined;
  /** Everything the person wrote and did not send yet. */
  unsent: ReviewComment[];
  /** The text on screen has been there long enough to be read. */
  seen: boolean;
  /** Reads the file again. False when it is no longer the text on screen, which is then replaced. */
  isCurrent: () => Promise<boolean>;
}

/** Sends the decision, says what happened, offers an undo and moves on to the next waiting review. */
export function useDecision({ approval, version, unsent, seen, isCurrent }: Options) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { projectId, approvals, approvalsAction, approvalsUndoBatch, reloadAll } = useApi();
  const { toast } = useNotifications();
  const { currentProject } = useProjects();
  const [sending, setSending] = useState<Decision | null>(null);

  const undo = async (id: string, restore: () => void) => {
    const result = await approvalsUndoBatch([id]);
    if (!result.ok || result.data?.failed.length) {
      toast({ tone: 'error', message: t('review.undoFailed'), detail: result.error ?? result.data?.failed[0]?.error });
      return;
    }
    restore();
    await reloadAll();
    navigate(`/reviews/${encodeURIComponent(id)}`);
  };

  const decide = async (decision: Decision, note = ''): Promise<boolean> => {
    if (!approval || !seen || sending) return false;
    const { id, title } = approval;
    const review = reviewKey(projectId, id);
    const all = decision === 'needs-revision' && note ? [createComment(note), ...unsent] : unsent;
    const summary = feedbackSummary(all);
    const body = {
      approve: { response: 'Approved via dashboard' },
      reject: { response: note },
      'needs-revision': {
        response: summary,
        annotations: JSON.stringify({ decision, comments: all, summary, timestamp: new Date().toISOString() }, null, 2),
        comments: all,
      },
    }[decision];

    setSending(decision);
    try {
      // The live update may be late or lost. The page then shows the new text and says so.
      // When the file cannot be read, the server knows what is still possible.
      if (!(await isCurrent().catch(() => true))) return false;
      const result = await approvalsAction(id, decision, { ...body, version });
      // It can still change on the way to the server
      if (result.status === 409 && !(await isCurrent().catch(() => true))) return false;
      if (!result.ok) {
        // Somebody else was faster, and this page does not know yet
        if (result.status === 422) void reloadAll();
        const known = { 410: t('review.missing'), 422: t('review.closed'), 423: t('review.unreadable'), 415: t('review.refused') }[result.status];
        toast({ tone: 'error', message: t('review.sendFailed'), detail: known ?? result.error });
        return false;
      }
    } catch (error) {
      toast({ tone: 'error', message: t('review.sendFailed'), detail: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      setSending(null);
    }
    replaceUnsent(review, []);
    clearStored(noteKey(review));
    toast({
      tone: decision === 'approve' ? 'success' : 'info',
      message: t(`review.sent.${decision}`, { title }),
      detail: currentProject?.instances.length ? undefined : t('review.agentLater'),
      action: {
        label: t('ui.undo'),
        run: () =>
          void undo(id, () => {
            replaceUnsent(review, all);
            if (decision === 'reject') writeStored(noteKey(review), note);
          }),
      },
    });
    const next = waitingReviews(approvals).find((a) => a.id !== id);
    navigate(next ? `/reviews/${encodeURIComponent(next.id)}` : '/reviews', { replace: true });
    void reloadAll();
    return true;
  };

  return { decide, sending };
}
