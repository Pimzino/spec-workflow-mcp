import type { ReviewComment } from '../api/types';
import type { SourceRange } from '../markdown/sourceMap';

export type Selection = Required<Pick<ReviewComment, 'selectedText' | 'startOffset' | 'endOffset'>>;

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
