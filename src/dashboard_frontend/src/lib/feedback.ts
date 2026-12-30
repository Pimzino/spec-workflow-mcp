import type { ReviewComment } from '../api/types';

/** The text the agent reads. The wording is part of the contract with the MCP tools, so it is not translated. */
export function feedbackSummary(comments: Pick<ReviewComment, 'type' | 'comment' | 'selectedText'>[]): string {
  const general = comments.filter((c) => c.type === 'general');
  const inText = comments.filter((c) => c.type === 'selection');
  const short = (text = '') => (text.length > 50 ? `${text.slice(0, 50)}...` : text);
  return [
    `Feedback Summary (${comments.length} comments):\n`,
    ...(general.length ? ['General Comments:', ...general.map((c, i) => `${i + 1}. ${c.comment}`), ''] : []),
    ...(inText.length ? ['Specific Text Comments:', ...inText.map((c, i) => `${i + 1}. "${short(c.selectedText)}": ${c.comment}`)] : []),
  ].join('\n');
}
