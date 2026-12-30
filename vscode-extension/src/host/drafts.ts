import type { Selection } from '../../../src/dashboard_frontend/src/lib/anchor';

/** One edit of a document: `removed` characters at `offset` became `added` others. */
export interface Edit {
  offset: number;
  removed: number;
  added: number;
}

/** A comment field that is open. */
export interface Draft {
  path: string;
  /** The document when the field was opened. */
  text: string;
  /** What was selected. Missing when the plus sign next to a line opened the field: VS Code does not say which line. */
  selection?: Selection;
  /** What happened to the document since then. */
  edits: Edit[];
}

/** A line of a document: where it starts and ends, and its number for people. */
export interface Line {
  start: number;
  end: number;
  number: number;
}

/**
 * The lines that somebody can have chosen with the plus sign. VS Code moves an open field along with the text, so its
 * place now (from `start` to `end`) leads back to the line then. When that line is inside a part that was replaced,
 * the field moves to the end of the part, and every line of the part is possible. Empty lines only count when there
 * is no other.
 */
export function possibleLines({ text, edits }: Draft, start: number, end: number): Line[] {
  for (const { offset, removed, added } of edits.toReversed()) {
    const back = (place: number, inside: number) => (place < offset ? place : place > offset + added ? place + removed - added : inside);
    [start, end] = [back(start, offset), back(end, offset + removed)];
  }
  const lines: Line[] = [];
  let from = 0;
  for (const [index, line] of text.split('\n').entries()) {
    if (from >= start && from <= end) lines.push({ start: from, end: from + line.replace(/\r$/, '').length, number: index + 1 });
    from += line.length + 1;
  }
  const filled = lines.filter((line) => text.slice(line.start, line.end).trim());
  return filled.length > 0 ? filled : lines.slice(0, 1);
}
