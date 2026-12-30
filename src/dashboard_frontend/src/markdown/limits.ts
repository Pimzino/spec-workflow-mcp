/** Real documents stay far below these. The time to parse a document grows much faster than its nesting, its tables and its blocks. */
const MAX_DEPTH = 60;
const MAX_TABLE_ROWS = 1000;
const MAX_COLUMNS = 500;
/** In all tables of a document together. */
const MAX_CELLS = 3000;
/** Without a blank line or a new list item, line after line belongs to the same paragraph. */
const MAX_BLOCK_LINES = 1000;
/** In all blocks of a document together. Only lines behind the first 100 of a block count, shorter blocks are read quickly. */
const MAX_LONG_BLOCK_LINES = 3000;
const LONG_BLOCK = 100;

const CONTAINERS = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))+/;

/** The line between the head and the rows of a table. */
const isDelimiter = (line: string) => line.includes('-') && /^[ \t>|:-]+$/.test(line);
const BLANK = /^[ \t>]*$/;
/** A heading, a bullet or a number with something behind it, or the edge of a code block. */
const NEW_BLOCK = /^[ \t]*(?:(?:#{1,6}|[-*+]|(\d{1,9})([.)]))[ \t]+\S|`{3,}[^`]*$|~{3})/;

/** At the start of a line, this opens a code block of the document itself. */
const OPEN_CODE = /^(?:(`{3,})[^`]*$|(~{3,}))/;
const CLOSE_CODE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
/** After HTML or an indented code block, it is not certain what the next mark means. Then every line counts. */
const UNCERTAIN = /^(?: {0,3}<|[ \t]+(?:`{3}|~{3}))/;

const widthOf = (space: string) => space.replaceAll('\t', '    ').length;

/** Whether formatting this text would keep the page busy for seconds, or fail. */
export function isTooComplex(source: string): boolean {
  /** The list items that the current line can belong to: where each one, and its text, begins. */
  const open: { indent: number; text: number }[] = [];
  /** `.` or `)` while a list with such numbers goes on. */
  let numbering = '';
  let blockLines = 0;
  let longBlockLines = 0;
  /** The marks that opened the code block the current line is in. Code is read quickly, whatever its length. */
  let code = '';
  let isUncertain = false;
  let rows = 0;
  let before = 0;
  /** Columns of the table the current line is in. Every row fills all of them, also a short one. */
  let columns = 0;
  let filled = 0;
  for (const line of source.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) {
    if (code) {
      const end = CLOSE_CODE.exec(line)?.[1];
      if (end?.startsWith(code)) code = '';
      continue;
    }
    isUncertain ||= UNCERTAIN.test(line);
    const opening = isUncertain ? null : OPEN_CODE.exec(line);
    if (opening) {
      code = opening[1] ?? opening[2]!;
      open.length = blockLines = rows = before = columns = 0;
      numbering = '';
      continue;
    }

    const isBlank = BLANK.test(line);
    const indent = widthOf(line.slice(0, line.length - line.trimStart().length));
    const start = NEW_BLOCK.exec(line);
    // More than three spaces further in than the text around it, or with a number out of nowhere, it is only text
    const isNew = start !== null &&
      indent - Math.max(0, ...open.map((item) => item.text).filter((text) => text <= indent)) <= 3 &&
      (!start[1] || Number(start[1]) === 1 || blockLines === 0 || start[2] === numbering);
    if (isNew) numbering = start[2] ?? '';
    blockLines = isBlank ? 0 : isNew ? 1 : blockLines + 1;
    if (blockLines > LONG_BLOCK) longBlockLines++;
    if (blockLines > MAX_BLOCK_LINES || longBlockLines > MAX_LONG_BLOCK_LINES) return true;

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
