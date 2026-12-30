import type { Decision } from '../shared/protocol';
import { ask, askForText, showInfo, showWarning } from './messages';
import { type Decided, DocumentChanged } from './project';
import type { Session } from './session';

export interface Reader {
  /** Whether exactly this text has been on screen. */
  hasSeen(id: string, content: string): boolean;
  open(id: string): Promise<void>;
}

const SENT = { approve: 'approved', 'needs-revision': 'changesRequested', reject: 'rejected' } as const;
/** One question at a time. A second click while a question is open is an accident. */
let asking = false;

/**
 * Asks for what a decision needs, saves it, and offers to take it back. A decision only applies to the text the
 * person was asked about, and nobody approves a text that was not on screen without being told.
 */
export async function decide(session: Session, ids: string[], decision: Decision, reader: Reader): Promise<void> {
  if (asking) return;
  asking = true;
  try {
    await session.run(async (project) => {
      const { t } = session;
      const listed = session.state.reviews.filter((review) => ids.includes(review.id));
      const reviews = await Promise.all(listed.map(({ id }) => project.getRequest(id)));
      if (reviews.length === 0) return session.refresh();
      const comments = reviews.reduce((sum, review) => sum + review.comments.length, 0);
      const title = reviews.length === 1 ? reviews[0]!.title : t('host.documents', { count: reviews.length });
      let note = '';

      if (decision === 'approve') {
        const unread = reviews.filter(({ id, document }) => document && !reader.hasSeen(id, document.content));
        if (comments > 0 || unread.length > 0) {
          const request = t('review.requestChanges');
          const approve = t(comments ? 'review.approveDialog.discard' : 'host.approveAnyway');
          const question = reviews.length === 1 ? t('host.approveQuestion', { name: title }) : t('reviews.batch.approveTitle', { count: reviews.length });
          const open = t('host.openReview');
          const detail = [
            unread.length > 0 && reviews.length === 1 ? t('host.unreadOne') : `${t('host.unread')}\n${unread.map((review) => `\u2022 ${review.title}`).join('\n')}`,
            comments > 0 && `${t('review.approveDialog.title', { count: comments })}. ${t('review.approveDialog.body')}`,
          ].filter(Boolean);
          const choice = await ask(question, detail.join('\n\n'), ...(unread.length && reviews.length === 1 ? [open] : []), ...(comments ? [request] : []), approve);
          if (!choice) return;
          if (choice === open) return reader.open(reviews[0]!.id);
          if (choice === request) decision = 'needs-revision';
        }
      } else {
        // Comments say what should change. Without any, the agent would not know what to do.
        const optional = decision === 'needs-revision' && reviews.every((review) => review.comments.length > 0);
        const prompt = decision === 'reject' ? t('review.rejectDialog.body') : t(optional ? 'review.changesDialog.withComments' : 'review.changesDialog.noComments', { count: comments });
        const answer = await askForText({
          title: `${t(decision === 'reject' ? 'review.reject' : 'review.requestChanges')}: ${title}`,
          prompt: decision === 'reject' && comments ? `${prompt} ${t('review.commentsLost', { count: comments })}` : prompt,
          placeHolder: t(optional ? 'review.changesDialog.optionalNote' : decision === 'reject' ? 'review.rejectDialog.reason' : 'review.commentPlaceholder'),
          validateInput: (value) => (optional || value.trim() ? undefined : t('host.required')),
        });
        if (answer === undefined) return;
        note = answer.trim();
      }

      const done: Decided[] = [];
      const changed: string[] = [];
      let problem: unknown;
      for (const { id, title: name, document } of reviews) {
        try {
          done.push(await project.decide(id, decision, document?.version ?? '', note));
        } catch (error) {
          if (error instanceof DocumentChanged) changed.push(name);
          else problem = error;
        }
      }
      await session.refresh();
      if (done.length > 0) {
        const undo = t('ui.undo');
        const name = done.length === 1 ? done[0]!.title : t('host.documents', { count: done.length });
        void showInfo(t(`host.${SENT[decision]}`, { name }), undo).then(async (choice) => {
          if (choice !== undo) return;
          for (const decided of done) await session.run(() => project.undo(decided));
          await session.refresh();
        });
      }
      if (changed.length > 0) void showWarning(`${t('review.changed')} (${changed.join(', ')})`);
      if (problem) throw problem;
    });
  } finally {
    asking = false;
  }
}
