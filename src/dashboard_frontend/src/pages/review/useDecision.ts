import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../api/ApiProvider';
import { useProjects } from '../../api/ProjectProvider';
import { waitingReviews } from '../../api/phases';
import type { Approval, ReviewComment } from '../../api/types';
import { useNotifications } from '../../notifications/NotificationProvider';
import { feedbackSummary } from '../../lib/feedback';
import { saveComments } from './comments';

export type Decision = 'approve' | 'needs-revision' | 'reject';

/** Sends the decision, says what happened, offers an undo and moves on to the next waiting review. */
export function useDecision(approval: Approval | undefined, comments: ReviewComment[]) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { approvals, approvalsAction, approvalsUndoBatch, reloadAll } = useApi();
  const { toast } = useNotifications();
  const { currentProject } = useProjects();
  const [sending, setSending] = useState<Decision | null>(null);

  const undo = async (id: string, saved: ReviewComment[]) => {
    const result = await approvalsUndoBatch([id]);
    if (!result.ok || result.data?.failed.length) {
      toast({ tone: 'error', message: t('review.undoFailed'), detail: result.error ?? result.data?.failed[0]?.error });
      return;
    }
    saveComments(id, saved);
    await reloadAll();
    navigate(`/reviews/${encodeURIComponent(id)}`);
  };

  const decide = async (decision: Decision, note = ''): Promise<boolean> => {
    if (!approval) return false;
    const { id, title } = approval;
    const all: ReviewComment[] =
      decision === 'needs-revision' && note
        ? [{ id: `comment_${Date.now()}`, type: 'general', comment: note, timestamp: new Date().toISOString() }, ...comments]
        : comments;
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
    const result = await approvalsAction(id, decision, body);
    setSending(null);
    if (!result.ok) {
      toast({ tone: 'error', message: t('review.sendFailed'), detail: result.error });
      return false;
    }
    saveComments(id, []);
    toast({
      tone: decision === 'approve' ? 'success' : 'info',
      message: t(`review.sent.${decision}`, { title }),
      detail: currentProject?.instances.length ? undefined : t('review.agentLater'),
      action: { label: t('ui.undo'), run: () => void undo(id, comments) },
    });
    const next = waitingReviews(approvals).find((a) => a.id !== id);
    navigate(next ? `/reviews/${encodeURIComponent(next.id)}` : '/reviews', { replace: true });
    void reloadAll();
    return true;
  };

  return { decide, sending };
}
