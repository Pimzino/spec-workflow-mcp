import { useCallback, useMemo, useState } from 'react';
import type { ReviewComment } from '../../api/types';
import { clearStored, readStored, useSharedState, writeStored } from '../../lib/useStoredState';
import type { SourceMark, SourceRange } from '../../markdown/sourceMap';

const HIGHLIGHT = { bg: 'rgba(255, 230, 46, 0.35)', border: '#FFE62E', name: '#FFE62E' };
/** Names a review in this browser. A copied project has the same review IDs, so the ID alone is not enough. */
export const reviewKey = (projectId: string, reviewId: string) => `${projectId}:${reviewId}`;

const storageKey = (review: string) => `swm:comments:${review}`;
const draftsKey = (review: string) => `swm:drafts:${review}`;
export const noteKey = (review: string) => `swm:note:${review}`;

type Selection = Required<Pick<ReviewComment, 'selectedText' | 'startOffset' | 'endOffset'>>;

/** The text is kept, not only its position: the agent may rewrite the file while somebody types. */
export const select = (source: string, { start, end }: SourceRange): Selection => ({ selectedText: source.slice(start, end), startOffset: start, endOffset: end });

/** Where a selected text sits now. When it occurs more than once, the place closest to the old one wins. */
export function find({ selectedText: text, startOffset: start = -1, endOffset: end = -1 }: Partial<Selection>, source: string): SourceRange | null {
  if (!text) return null;
  if (start >= 0 && source.slice(start, end) === text) return { start, end };
  const before = start < 0 ? -1 : source.lastIndexOf(text, start);
  const after = source.indexOf(text, Math.max(0, start));
  const found = before < 0 || (after >= 0 && after - start < start - before) ? after : before;
  return found < 0 ? null : { start: found, end: found + text.length };
}

export const anchor = (comment: ReviewComment, source: string): SourceRange | null => (comment.type === 'selection' ? find(comment, source) : null);

/** With the position in the text that is on screen now. */
function placed(comment: ReviewComment, source: string): ReviewComment {
  const range = anchor(comment, source);
  return range ? { ...comment, startOffset: range.start, endOffset: range.end } : comment;
}

export interface Note {
  comment: ReviewComment;
  range: SourceRange | null;
  /** Position in the document, counted from 1. General comments have none. */
  n?: number;
}

/** General comments first, then the rest in reading order. */
export function toNotes(comments: ReviewComment[], source: string): Note[] {
  const all = comments.map((comment) => ({ comment, range: anchor(comment, source) }));
  const loose = all.filter((note) => !note.range);
  const inText = all.filter((note) => note.range).sort((a, b) => a.range!.start - b.range!.start);
  return [...loose, ...inText.map((note, i) => ({ ...note, n: i + 1 }))];
}

export function toMarks(notes: Note[], draft: SourceRange | null): SourceMark[] {
  const marks: SourceMark[] = notes.flatMap(({ comment, range, n }) => (range ? [{ ...range, id: comment.id, n }] : []));
  return draft ? [...marks, { ...draft, id: 'draft' }] : marks;
}

/** The text the agent reads. The wording is part of the contract with the MCP tools, so it is not translated. */
export function feedbackSummary(comments: ReviewComment[]): string {
  const general = comments.filter((c) => c.type === 'general');
  const inText = comments.filter((c) => c.type === 'selection');
  const short = (text = '') => (text.length > 50 ? `${text.slice(0, 50)}...` : text);
  return [
    `Feedback Summary (${comments.length} comments):\n`,
    ...(general.length ? ['General Comments:', ...general.map((c, i) => `${i + 1}. ${c.comment}`), ''] : []),
    ...(inText.length ? ['Specific Text Comments:', ...inText.map((c, i) => `${i + 1}. "${short(c.selectedText)}": ${c.comment}`)] : []),
  ].join('\n');
}

/** Text that is being typed: a new comment, or a new version of the comment with this id. */
export interface Draft {
  text: string;
  selection?: Selection;
}
export type Drafts = Record<string, Draft>;
export const NEW = 'new';

const newId = () => `comment_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

export function createComment(text: string, selection?: Selection): ReviewComment {
  const base = { id: newId(), comment: text, timestamp: new Date().toISOString() };
  return selection ? { ...base, type: 'selection', ...selection, highlightColor: HIGHLIGHT } : { ...base, type: 'general' };
}

/** All comments as they would be sent now. What is still in a text field counts, so it is not lost. */
export function withDrafts(comments: ReviewComment[], drafts: Drafts): ReviewComment[] {
  const edited = comments.map((comment) => {
    const text = drafts[comment.id]?.text.trim();
    return text && text !== comment.comment ? { ...comment, comment: text, timestamp: new Date().toISOString() } : comment;
  });
  const added = drafts[NEW];
  return added?.text.trim() ? [...edited, createComment(added.text.trim(), added.selection)] : edited;
}

const NO_COMMENTS: ReviewComment[] = [];
const NO_DRAFTS: Drafts = {};

/** What a person wrote about a review and did not send yet. `review` is a reviewKey, here and below. */
export const readUnsent = (review: string): ReviewComment[] => withDrafts(readStored(storageKey(review), NO_COMMENTS), readStored(draftsKey(review), NO_DRAFTS));

/** After a decision nothing is left, after an undo the comments are back. */
export function replaceUnsent(review: string, comments: ReviewComment[]) {
  clearStored(draftsKey(review));
  if (comments.length) writeStored(storageKey(review), comments);
  else clearStored(storageKey(review));
}

/** Comments and half-typed text stay in the browser until the decision is sent. Every window works on the same comments. */
export function useComments(review: string, source: string) {
  const [comments, change] = useSharedState(storageKey(review), NO_COMMENTS);
  const [drafts, setDrafts] = useState(() => readStored(draftsKey(review), NO_DRAFTS));

  const setDraft = useCallback(
    (key: string, draft: Draft | null) =>
      setDrafts(({ [key]: _old, ...others }) => {
        const next = draft ? { ...others, [key]: draft } : others;
        if (Object.keys(next).length) writeStored(draftsKey(review), next);
        else clearStored(draftsKey(review));
        return next;
      }),
    [review],
  );
  /** Turns a draft into a comment. Returns its id. */
  const save = useCallback(
    (key: string): string => {
      const draft = drafts[key];
      const text = draft?.text.trim();
      if (!draft || !text) return key;
      const added = key === NEW ? createComment(text, draft.selection) : null;
      change((prev) => (added ? [...prev, added] : prev.map((c) => (c.id === key ? { ...c, comment: text, timestamp: new Date().toISOString() } : c))));
      setDraft(key, null);
      return added?.id ?? key;
    },
    [drafts, change, setDraft],
  );
  const remove = useCallback(
    (id: string) => {
      change((prev) => prev.filter((c) => c.id !== id));
      setDraft(id, null);
    },
    [change, setDraft],
  );

  const notes = useMemo(() => toNotes(comments, source), [comments, source]);
  const unsent = useMemo(() => withDrafts(comments, drafts).map((comment) => placed(comment, source)), [comments, drafts, source]);
  return { notes, unsent, drafts, setDraft, save, remove };
}
