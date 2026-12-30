/** Real documents stay far below these. The time to parse a document grows much faster than its nesting, its tables and its blocks. */
const MAX_DEPTH = 60;
const MAX_TABLE_ROWS = 1000;
const MAX_COLUMNS = 500;
/** In all tables of a document together. */
const MAX_CELLS = 3000;
/** Without a blank line or a new list item, line after line belongs to the same paragraph. */
const MAX_BLOCK_LINES = 1000;

const CONTAINERS = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))+/;

/** The line between the head and the rows of a table. */
const isDelimiter = (line: string) => line.includes('-') && /^[ \t>|:-]+$/.test(line);
const BLANK = /^[ \t>]*$/;
/** A heading, a bullet or a number with something behind it, or the edge of a code block. */
const NEW_BLOCK = /^[ \t]*(?:(?:#{1,6}|[-*+]|(\d{1,9})([.)]))[ \t]+\S|`{3,}[^`]*$|~{3})/;

const widthOf = (space: string) => space.replaceAll('\t', '    ').length;

/** Whether formatting this text would keep the page busy for seconds, or fail. */
export function isTooComplex(source: string): boolean {
  /** The list items that the current line can belong to: where each one, and its text, begins. */
  const open: { indent: number; text: number }[] = [];
  /** `.` or `)` while a list with such numbers goes on. */
  let numbering = '';
  let blockLines = 0;
  let rows = 0;
  let before = 0;
  /** Columns of the table the current line is in. Every row fills all of them, also a short one. */
  let columns = 0;
  let filled = 0;
  for (const line of source.split(/\r\n|\n|\r/)) {
    const isBlank = BLANK.test(line);
    const indent = widthOf(line.slice(0, line.length - line.trimStart().length));
    const start = NEW_BLOCK.exec(line);
    // More than three spaces further in than the text around it, or with a number out of nowhere, it is only text
    const isNew = start !== null &&
      indent - Math.max(0, ...open.map((item) => item.text).filter((text) => text <= indent)) <= 3 &&
      (!start[1] || Number(start[1]) === 1 || blockLines === 0 || start[2] === numbering);
    if (isNew) numbering = start[2] ?? '';
    blockLines = isBlank ? 0 : isNew ? 1 : blockLines + 1;
    if (blockLines > MAX_BLOCK_LINES) return true;

    const cells = line.includes('|') ? line.split('|').length - 1 : 0;
    rows = cells ? rows + 1 : 0;
    if (rows > MAX_TABLE_ROWS || cells > MAX_COLUMNS) return true;
    // With one column, the line may go without a |
    if ((cells || before) && isDelimiter(line)) {
      columns = Math.max(cells - 1, 1);
    } else if (isBlank || (!cells && isNew)) {
      columns = 0;
    }
    before = cells;
    filled += columns;
    if (filled > MAX_CELLS) return true;

    const markers = CONTAINERS.exec(line)?.[0];
    if (!markers) continue;
    const own = markers.replace(/[ \t]/g, '').match(/>|[-*+]|\d+[.)]/g)?.length ?? 0;
    while (open.length && open.at(-1)!.indent >= indent) open.pop();
    if (open.length + own > MAX_DEPTH) return true;
    open.push({ indent, text: widthOf(markers) + 1 });
  }
  return false;
}
