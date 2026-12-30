/** Real documents stay far below these. The time to parse a document grows much faster than its nesting and its tables. */
const MAX_DEPTH = 60;
const MAX_TABLE_ROWS = 1000;
const MAX_COLUMNS = 500;

const CONTAINERS = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))+/;

/** Whether formatting this text would keep the page busy for seconds, or fail. */
export function isTooComplex(source: string): boolean {
  /** Indents of the list items that the current line can belong to. */
  const open: number[] = [];
  let rows = 0;
  for (const line of source.split('\n')) {
    const cells = line.includes('|') ? line.split('|').length - 1 : 0;
    rows = cells ? rows + 1 : 0;
    if (rows > MAX_TABLE_ROWS || cells > MAX_COLUMNS) return true;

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
