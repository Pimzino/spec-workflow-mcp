import * as vscode from 'vscode';
import type { Decision } from '../shared/protocol';
import { ask, askForText, showInfo, showWarning } from './messages';
import { type Decided, DocumentChanged, type Project, type ReviewRequest } from './project';
import type { Session } from './session';
import { findUnsaved, type Unsaved } from './unsaved';

export interface Reader {
  /** Whether exactly this text has been on screen. */
  hasSeen(id: string, content: string): boolean;
  open(id: string): Promise<void>;
}

/** The editor may show other line endings than the file has, and never shows a byte order mark. */
export const comparable = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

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
      // The person decides about the text in the editor, so that has to be the text in the file. A rejection is about the request.
      const unsaved = new Map<string, Unsaved[]>();
      if (decision !== 'reject') {
        for (const { id, document } of reviews) {
          const editors = document ? await findUnsaved(document.path) : [];
          if (editors.length > 0) unsaved.set(id, editors);
        }
      }
      const list = (found: ReviewRequest[], one: string, several: string) =>
        found.length > 0 && (reviews.length === 1 ? t(one) : `${t(several)}\n${found.map((review) => `\u2022 ${review.title}`).join('\n')}`);
      const unsavedReviews = reviews.filter(({ id }) => unsaved.has(id));
      // Saving writes a file, so the question names it
      const unsavedList = unsavedReviews.length > 0 && [
        t(reviews.length === 1 ? 'host.unsavedOne' : 'host.unsaved'),
        ...unsavedReviews.map(({ title: name, document }) => {
          const path = vscode.workspace.asRelativePath(document!.path);
          return reviews.length === 1 ? path : `\u2022 ${name}\n   ${path}`;
        }),
      ].join('\n');

      let isConfirmed = false;
      if (decision === 'approve') {
        // An agent can change an open editor too, so being on screen right now is not enough
        const isRead = (id: string, { text }: Unsaved) => text !== undefined && reader.hasSeen(id, text);
        const unread = reviews.filter(({ id, document }) => document && !(unsaved.get(id)?.every((editor) => isRead(id, editor)) ?? reader.hasSeen(id, document.content)));
        if (comments > 0 || unread.length > 0 || unsavedList) {
          const request = t(unsavedList ? 'host.saveAndRequest' : 'review.requestChanges');
          const approve = t(unsavedList ? 'host.saveAndApprove' : comments ? 'review.approveDialog.discard' : 'host.approveAnyway');
          const question = reviews.length === 1 ? t('host.approveQuestion', { name: title }) : t('reviews.batch.approveTitle', { count: reviews.length });
          const open = t('host.openReview');
          const detail = [
            unsavedList,
            list(unread, 'host.unreadOne', 'host.unread'),
            comments > 0 && `${t('review.approveDialog.title', { count: comments })}. ${t('review.approveDialog.body')}`,
          ].filter(Boolean);
          const choice = await ask(question, detail.join('\n\n'), ...(unread.length && reviews.length === 1 ? [open] : []), ...(comments ? [request] : []), approve);
          if (!choice) return;
          if (choice === open) return reader.open(reviews[0]!.id);
          if (choice === request) decision = 'needs-revision';
          isConfirmed = true;
        }
      }
      // Also after "Request changes" in the question above, unless the comments already say everything
      if (decision !== 'approve' && !(isConfirmed && reviews.every((review) => review.comments.length > 0))) {
        if (unsavedList && !isConfirmed) {
          const save = t('host.saveAndRequest');
          if ((await ask(`${t('review.requestChanges')}: ${title}`, unsavedList, save)) !== save) return;
        }
        // Comments say what should change. Without any, the agent would not know what to do.
        const optional = decision === 'needs-revision' && reviews.every((review) => review.comments.length > 0);
        const prompt = decision === 'reject' ? t('review.rejectDialog.body') : t(optional ? 'review.changesDialog.withComments' : 'review.changesDialog.noComments', { count: comments });
        // Only where the text on screen came from. A review with another text keeps that one.
        const notes = reviews.map(({ id }) => session.getNote(project, id));
        const value = notes.every((text) => text === notes[0]) ? notes[0]! : '';
        const shown = reviews.filter((_, i) => notes[i] === value);
        const answer = await askForText({
          title: `${t(decision === 'reject' ? 'review.reject' : 'review.requestChanges')}: ${title}`,
          prompt: decision === 'reject' && comments ? `${prompt} ${t('review.commentsLost', { count: comments })}` : prompt,
          placeholder: t(optional ? 'review.changesDialog.optionalNote' : decision === 'reject' ? 'review.rejectDialog.reason' : 'review.commentPlaceholder'),
          value,
          validate: (text) => (optional || text.trim() ? undefined : t('host.required')),
          onChange: (text) => shown.forEach(({ id }) => session.setNote(project, id, text)),
        });
        if (answer === undefined) return;
        note = answer.trim();
      }

      const done: Decided[] = [];
      const changed: string[] = [];
      let problem: unknown;
      const saved = await saveAll(project, reviews, unsaved).catch((error: unknown) => {
        if (error instanceof DocumentChanged) return error;
        throw error;
      });
      if (saved instanceof DocumentChanged) return void showWarning(`${t('review.changed')} (${saved.message})`);
      if (typeof saved === 'string') return void showWarning(t('host.notSaved', { name: saved }));
      for (const { id, title: name, version, document } of saved) {
        try {
          // Somebody went on typing while a question was open
          if (decision !== 'reject' && document && (await findUnsaved(document.path)).length > 0) throw new DocumentChanged(name);
          done.push(await project.decide(id, decision, version, note));
          // A review can have another text that was not sent
          if (session.getNote(project, id).trim() === note) session.setNote(project, id, '');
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
          const ids = new Set(done.map(({ id }) => id));
          await session.own(async () => {
            for (const decided of done) {
              await session.run(async () => {
                await project.undo(decided);
                // Somebody can have written a new reason by now
                if (decision === 'reject' && !session.getNote(project, decided.id)) session.setNote(project, decided.id, note);
              });
            }
          }, ({ id }) => ids.has(id));
        });
      }
      if (changed.length > 0) void showWarning(`${t('review.changed')} (${changed.join(', ')})`);
      if (problem) throw problem;
    });
  } finally {
    asking = false;
  }
}

/**
 * Saves the open changes. Returns the requests with exactly the texts that were saved, or the title of one that could
 * not be. Throws DocumentChanged when an editor has another text now than the one the question was about.
 */
async function saveAll(project: Project, reviews: ReviewRequest[], unsaved: Map<string, Unsaved[]>): Promise<ReviewRequest[] | string> {
  const saved = new Map<string, (string | undefined)[]>();
  for (const { id, title } of reviews) {
    const texts: (string | undefined)[] = [];
    const editors = unsaved.get(id) ?? [];
    // The folder may have become a link out of the project while the question was open
    if (editors.length > 0 && !(await project.getRequest(id)).document) return title;
    for (const editor of editors) {
      if (!editor.isUnchanged()) throw new DocumentChanged(title);
      const result = await editor.save().catch(() => undefined);
      if (!result) return title;
      texts.push(result.text);
    }
    saved.set(id, texts);
  }
  const current: ReviewRequest[] = [];
  for (const review of reviews) {
    const texts = saved.get(review.id)!;
    if (texts.length === 0) {
      current.push(review);
      continue;
    }
    const request = await project.getRequest(review.id);
    // Another program may have written the file since, or two editors held different texts
    const { document } = request;
    if (!document || texts.some((text) => text !== undefined && comparable(text) !== comparable(document.content))) return review.title;
    current.push(request);
  }
  return current;
}
