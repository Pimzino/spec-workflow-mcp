/** Real documents stay far below these. The time to parse a document grows much faster than its nesting and its tables. */
const MAX_DEPTH = 60;
const MAX_TABLE_ROWS = 1000;
const MAX_COLUMNS = 500;
/** In all tables of a document together. */
const MAX_CELLS = 3000;

const CONTAINERS = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))+/;

/** The line between the head and the rows of a table. */
const isDelimiter = (line: string) => line.includes('-') && /^[ \t>|:-]+$/.test(line);
const BLANK = /^[ \t>]*$/;
const NEW_BLOCK = /^[ \t]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]/;

/** Whether formatting this text would keep the page busy for seconds, or fail. */
export function isTooComplex(source: string): boolean {
  /** Indents of the list items that the current line can belong to. */
  const open: number[] = [];
  let rows = 0;
  let before = 0;
  /** Columns of the table the current line is in. Every row fills all of them, also a short one. */
  let columns = 0;
  let filled = 0;
  for (let line of source.split('\n')) {
    line = line.replace(/\r$/, '');
    const cells = line.includes('|') ? line.split('|').length - 1 : 0;
    rows = cells ? rows + 1 : 0;
    if (rows > MAX_TABLE_ROWS || cells > MAX_COLUMNS) return true;
    // With one column, the line may go without a |
    if ((cells || before) && isDelimiter(line)) {
      columns = Math.max(cells - 1, 1);
    } else if (BLANK.test(line) || (!cells && NEW_BLOCK.test(line))) {
      columns = 0;
    }
    before = cells;
    filled += columns;
    if (filled > MAX_CELLS) return true;

    const markers = CONTAINERS.exec(line)?.[0];
    if (!markers) continue;
    const own = markers.replace(/[ \t]/g, '').match(/>|[-*+]|\d+[.)]/g)?.length ?? 0;
    const indent = line.length - line.trimStart().length;
    while (open.length && open.at(-1)! >= indent) open.pop();
    if (open.length + own > MAX_DEPTH) return true;
    open.push(indent);
  }
  return false;
}
