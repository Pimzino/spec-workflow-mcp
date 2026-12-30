import * as vscode from 'vscode';
import type { Decision } from '../shared/protocol';
import type { Decided } from './project';
import type { Session } from './session';

const SENT = { approve: 'approved', 'needs-revision': 'changesRequested', reject: 'rejected' } as const;

/** Asks for what a decision needs, saves it, and offers to take it back. */
export async function decide(session: Session, ids: string[], decision: Decision): Promise<void> {
  await session.run(async (project) => {
    const { t } = session;
    const reviews = session.state.reviews.filter((review) => ids.includes(review.id));
    if (reviews.length === 0) return session.refresh();
    const comments = reviews.reduce((sum, review) => sum + review.comments, 0);
    const title = reviews.length === 1 ? reviews[0]!.title : t('host.documents', { count: reviews.length });
    let note = '';

    if (decision === 'approve' && comments > 0) {
      const request = t('review.requestChanges');
      const discard = t('review.approveDialog.discard');
      const choice = await vscode.window.showWarningMessage(t('review.approveDialog.title', { count: comments }), { modal: true, detail: t('review.approveDialog.body') }, request, discard);
      if (!choice) return;
      if (choice === request) decision = 'needs-revision';
    } else if (decision !== 'approve') {
      // Comments say what should change. Without any, the agent would not know what to do.
      const optional = decision === 'needs-revision' && reviews.every((review) => review.comments > 0);
      const answer = await vscode.window.showInputBox({
        title: `${t(decision === 'reject' ? 'review.reject' : 'review.requestChanges')}: ${title}`,
        prompt: t(decision === 'reject' ? 'review.rejectDialog.body' : optional ? 'review.changesDialog.withComments' : 'review.changesDialog.noComments', { count: comments }),
        placeHolder: t(optional ? 'review.changesDialog.optionalNote' : decision === 'reject' ? 'review.rejectDialog.reason' : 'review.commentPlaceholder'),
        ignoreFocusOut: true,
        validateInput: (value) => (optional || value.trim() ? undefined : t('host.required')),
      });
      if (answer === undefined) return;
      note = answer.trim();
    }

    const done: Decided[] = [];
    let problem: unknown;
    for (const { id } of reviews) {
      try {
        done.push(await project.decide(id, decision, note));
      } catch (error) {
        problem = error;
      }
    }
    await session.refresh();
    if (done.length > 0) {
      const undo = t('ui.undo');
      const name = done.length === 1 ? done[0]!.title : t('host.documents', { count: done.length });
      void vscode.window.showInformationMessage(t(`host.${SENT[decision]}`, { name }), undo).then(async (choice) => {
        if (choice !== undo) return;
        for (const decided of done) await session.run(() => project.undo(decided));
        await session.refresh();
      });
    }
    if (problem) throw problem;
  });
}
