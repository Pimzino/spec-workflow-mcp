import { useCallback, useMemo, useState } from 'react';
import type { ReviewComment } from '../../api/types';
import { readStored, writeStored } from '../../lib/useStoredState';
import type { SourceMark, SourceRange } from '../../markdown/sourceMap';

const HIGHLIGHT = { bg: 'rgba(255, 230, 46, 0.35)', border: '#FFE62E', name: '#FFE62E' };
const storageKey = (reviewId: string) => `swm:comments:${reviewId}`;

/** Where a comment sits now. The agent may rewrite the file while someone reads, so offsets are checked against the text. */
export function anchor(comment: ReviewComment, source: string): SourceRange | null {
  const { selectedText: text, startOffset: start = -1, endOffset: end = -1 } = comment;
  if (comment.type !== 'selection' || !text) return null;
  if (start >= 0 && source.slice(start, end) === text) return { start, end };
  const found = source.indexOf(text);
  return found < 0 ? null : { start: found, end: found + text.length };
}

export interface Note {
  comment: ReviewComment;
  range: SourceRange | null;
  /** Position in the document, counted from 1. General comments have none. */
  n?: number;
}

/** General comments first, then the rest in reading order. */
export function toNotes(comments: ReviewComment[], source: string): Note[] {
  const placed = comments.map((comment) => ({ comment, range: anchor(comment, source) }));
  const loose = placed.filter((note) => !note.range);
  const inText = placed.filter((note) => note.range).sort((a, b) => a.range!.start - b.range!.start);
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

export function saveComments(reviewId: string, comments: ReviewComment[]) {
  if (comments.length) writeStored(storageKey(reviewId), comments);
  else localStorage.removeItem(storageKey(reviewId));
}

/** Comments are kept in the browser until the decision is sent, so a reload does not lose them. */
export function useComments(reviewId: string, source: string) {
  const [comments, setComments] = useState<ReviewComment[]>(() => readStored(storageKey(reviewId), []));
  const change = useCallback(
    (update: (prev: ReviewComment[]) => ReviewComment[]) =>
      setComments((prev) => {
        const next = update(prev);
        saveComments(reviewId, next);
        return next;
      }),
    [reviewId],
  );

  const add = useCallback(
    (comment: string, range: SourceRange | null) => {
      const id = `comment_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
      const base = { id, comment, timestamp: new Date().toISOString() };
      change((prev) => [
        ...prev,
        range
          ? {
              ...base,
              type: 'selection',
              selectedText: source.slice(range.start, range.end),
              startOffset: range.start,
              endOffset: range.end,
              highlightColor: HIGHLIGHT,
            }
          : { ...base, type: 'general' },
      ]);
      return id;
    },
    [change, source],
  );
  const edit = useCallback(
    (id: string, comment: string) =>
      change((prev) => prev.map((c) => (c.id === id ? { ...c, comment, timestamp: new Date().toISOString() } : c))),
    [change],
  );
  const remove = useCallback((id: string) => change((prev) => prev.filter((c) => c.id !== id)), [change]);

  const notes = useMemo(() => toNotes(comments, source), [comments, source]);
  return { comments, notes, add, edit, remove };
}
