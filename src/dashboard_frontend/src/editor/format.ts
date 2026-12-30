export type Format = 'bold' | 'list' | 'link' | 'code' | 'table' | 'mermaid';

/** Replace `from` to `to` with `text`, then select `select`. */
export interface Edit {
  from: number;
  to: number;
  text: string;
  select: [start: number, end: number];
}

const TABLE = '| Column | Column |\n|---|---|\n| Value | Value |';
const DIAGRAM = '```mermaid\ngraph LR\n  A[Start] --> B[End]\n```';

/** A block needs an empty line before and after it, but never more than one. */
function insertBlock(source: string, at: number, block: string, inner: [number, number]): Edit {
  const before = source.slice(0, at);
  const after = source.slice(at);
  const lead = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const tail = after === '' ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const start = at + lead.length;
  return { from: at, to: at, text: lead + block + tail, select: [start + inner[0], start + inner[1]] };
}

function wrap(source: string, start: number, end: number, sign: string): Edit {
  const size = sign.length;
  const text = source.slice(start, end);
  if (source.slice(start - size, start) === sign && source.slice(end, end + size) === sign) {
    return { from: start - size, to: end + size, text, select: [start - size, end - size] };
  }
  return { from: start, to: end, text: sign + text + sign, select: [start + size, end + size] };
}

/** What a toolbar button does to the text. It only touches the selection, never the rest of the document. */
export function applyFormat(format: Format, source: string, start: number, end: number): Edit {
  const selected = source.slice(start, end);
  switch (format) {
    case 'bold':
      return wrap(source, start, end, '**');
    case 'code':
      if (!selected.includes('\n')) return wrap(source, start, end, '`');
      return { from: start, to: end, text: `\`\`\`\n${selected.replace(/\n$/, '')}\n\`\`\`${selected.endsWith('\n') ? '\n' : ''}`, select: [start + 3, start + 3] };
    case 'link': {
      const text = `[${selected}](https://)`;
      const url = start + selected.length + 3;
      return { from: start, to: end, text, select: selected ? [url, url + 8] : [start + 1, start + 1] };
    }
    case 'list': {
      const from = source.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = source.indexOf('\n', end > start && source[end - 1] === '\n' ? end - 1 : end);
      const to = lineEnd < 0 ? source.length : lineEnd;
      const lines = source.slice(from, to).split('\n');
      const isList = lines.every((line) => /^\s*- /.test(line));
      const text = lines.map((line) => (isList ? line.replace(/^(\s*)- /, '$1') : `- ${line}`)).join('\n');
      return { from, to, text, select: lines.length > 1 ? [from, from + text.length] : [from + text.length, from + text.length] };
    }
    case 'table':
      return insertBlock(source, end, TABLE, [2, 8]);
    case 'mermaid':
      return insertBlock(source, end, DIAGRAM, [11, DIAGRAM.length - 4]);
  }
}

/**
 * Text fields turn every line break into \n. Give the lines that were not edited their own ending back,
 * so saving a file from Windows changes only what the user changed.
 */
export function restoreLineEndings(original: string, edited: string): string {
  if (!original.includes('\r')) return edited;
  const before = original.split(/(?<=\r\n|\r(?!\n)|\n)/);
  const endingOf = (line: string) => /(\r\n|\r|\n)$/.exec(line)?.[0] ?? '';
  const bodyOf = (line: string) => line.slice(0, line.length - endingOf(line).length);
  const after = edited.split('\n');
  const common = before.filter((line) => line.endsWith('\r\n')).length * 2 >= before.length ? '\r\n' : '\n';

  let head = 0;
  while (head < after.length && head < before.length && bodyOf(before[head]!) === after[head]) head++;
  let tail = 0;
  const lastHasEnding = endingOf(before.at(-1) ?? '') !== '';
  const old = lastHasEnding ? [...before, ''] : before;
  while (tail < after.length - head && tail < old.length - head && bodyOf(old[old.length - 1 - tail]!) === after[after.length - 1 - tail]) tail++;

  return after
    .map((line, i) => {
      if (i === after.length - 1) return line;
      const twin = i < head ? old[i] : i >= after.length - tail ? old[old.length - (after.length - i)] : undefined;
      return line + ((twin && endingOf(twin)) || common);
    })
    .join('');
}

export const withPlainLineEndings = (text: string) => text.replace(/\r\n?/g, '\n');
