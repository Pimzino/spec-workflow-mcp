import type { SourceRange } from './sourceMap';

/** The source range behind the current text selection, or null when it is empty or outside `root`. */
export function selectedRange(root: HTMLElement, source: string): SourceRange | null {
  const selection = getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;

  let start = -1;
  let end = -1;
  for (const span of root.querySelectorAll<HTMLElement>('[data-s]')) {
    const text = span.firstChild;
    if (!text || !range.intersectsNode(text)) continue;
    const base = Number(span.dataset.s);
    const from = text === range.startContainer ? range.startOffset : 0;
    const to = text === range.endContainer ? range.endOffset : (text.textContent?.length ?? 0);
    if (from >= to) continue;
    if (start < 0) start = base + from;
    end = base + to;
  }
  return start < 0 ? null : trimRange({ start, end }, source);
}

export function trimRange({ start, end }: SourceRange, source: string): SourceRange | null {
  while (start < end && /\s/.test(source[start]!)) start++;
  while (end > start && /\s/.test(source[end - 1]!)) end--;
  return start < end ? { start, end } : null;
}

/** Takes the most common markup out of a quote. Only for display, the agent gets the exact source text. */
export function plainQuote(source: string): string {
  return source
    .replace(/```\w*\n?/g, '')
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+\.|>)\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
