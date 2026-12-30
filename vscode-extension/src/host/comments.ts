import type { ApprovalComment } from '../../../src/dashboard/approval-storage';

/** A comment with everything the extension needs to show and change it. */
export type ReviewComment = ApprovalComment & { id: string };

/**
 * Versions before 1.2 saved the text as `text`. The server and the agents only know `comment`,
 * so such comments reached them empty.
 */
export function readComments(saved: unknown): ReviewComment[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((entry: unknown, i): ReviewComment[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { text, ...rest } = entry as ApprovalComment & { text?: unknown; startLine?: number };
    const comment = typeof rest.comment === 'string' ? rest.comment : text;
    if (typeof comment !== 'string') return [];
    return [
      {
        ...rest,
        id: typeof rest.id === 'string' ? rest.id : `comment_${i}`,
        type: rest.type ?? (rest.selectedText ? 'selection' : 'general'),
        comment,
        timestamp: rest.timestamp ?? '',
        lineNumber: rest.lineNumber ?? rest.startLine,
      },
    ];
  });
}

/** Where a comment belongs now. The agent may have changed the file, so the position is checked against the text. */
export function locate(comment: ReviewComment, content: string): { start: number; end: number } | null {
  const { selectedText: text, startOffset = -1, endOffset = -1, lineNumber } = comment;
  if (text) {
    if (startOffset >= 0 && content.slice(startOffset, endOffset) === text) return { start: startOffset, end: endOffset };
    const found = content.indexOf(text);
    if (found >= 0) return { start: found, end: found + text.length };
  }
  if (comment.type === 'general' || !lineNumber) return null;
  const lines = content.split('\n');
  if (lineNumber > lines.length) return null;
  const start = lines.slice(0, lineNumber - 1).reduce((sum, line) => sum + line.length + 1, 0);
  return { start, end: start + lines[lineNumber - 1]!.length };
}
