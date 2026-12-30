import { diffLines, diffWordsWithSpace } from 'diff';

export interface Piece {
  text: string;
  changed: boolean;
}

export interface Side {
  line: number;
  pieces: Piece[];
}

export interface Row {
  type: 'same' | 'change';
  old?: Side;
  new?: Side;
}

const toLines = (value: string) => value.replace(/\n$/, '').split('\n');
const plain = (text: string): Piece[] => [{ text, changed: false }];

/** Word changes inside a changed line. Lines with little in common are shown as a whole, scattered matches read as noise. */
function wordDiff(before: string, after: string): [Piece[], Piece[]] {
  const parts = diffWordsWithSpace(before, after);
  const kept = parts.reduce((sum, p) => sum + (p.added || p.removed ? 0 : p.value.length), 0);
  if (kept < Math.max(before.length, after.length) * 0.35) return [plain(before), plain(after)];
  const side = (skip: 'added' | 'removed') =>
    parts.filter((p) => !p[skip]).map((p) => ({ text: p.value, changed: Boolean(p.added || p.removed) }));
  return [side('added'), side('removed')];
}

/** Aligned rows. The split view shows them as they are, the unified view stacks the two sides. */
export function buildRows(before: string, after: string): Row[] {
  const rows: Row[] = [];
  let oldLine = 1;
  let newLine = 1;
  const changes = diffLines(before.replace(/\r\n/g, '\n'), after.replace(/\r\n/g, '\n'));
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i]!;
    const lines = toLines(change.value);
    if (!change.added && !change.removed) {
      for (const text of lines) {
        rows.push({ type: 'same', old: { line: oldLine++, pieces: plain(text) }, new: { line: newLine++, pieces: plain(text) } });
      }
      continue;
    }
    const removed = change.removed ? lines : [];
    let added = change.added ? lines : [];
    if (change.removed && changes[i + 1]?.added) added = toLines(changes[++i]!.value);
    for (let k = 0; k < Math.max(removed.length, added.length); k++) {
      const a = removed[k];
      const b = added[k];
      const [oldPieces, newPieces] = a !== undefined && b !== undefined ? wordDiff(a, b) : [plain(a ?? ''), plain(b ?? '')];
      rows.push({
        type: 'change',
        old: a === undefined ? undefined : { line: oldLine++, pieces: oldPieces },
        new: b === undefined ? undefined : { line: newLine++, pieces: newPieces },
      });
    }
  }
  return rows;
}

export function countChanges(rows: Row[]) {
  const changed = rows.filter((r) => r.type === 'change');
  return { added: changed.filter((r) => r.new).length, removed: changed.filter((r) => r.old).length };
}

export type Block = { kind: 'rows'; rows: Row[] } | { kind: 'fold'; id: number; rows: Row[] };

/** Hides long unchanged stretches and keeps a few lines around every change. */
export function foldRows(rows: Row[], context = 3): Block[] {
  const near = new Array<boolean>(rows.length).fill(false);
  rows.forEach((row, i) => {
    if (row.type === 'change') near.fill(true, Math.max(0, i - context), i + context + 1);
  });
  const blocks: Block[] = [];
  for (let i = 0; i < rows.length; ) {
    let end = i;
    while (end < rows.length && near[end] === near[i]) end++;
    const part = rows.slice(i, end);
    blocks.push(near[i] || part.length < 4 ? { kind: 'rows', rows: part } : { kind: 'fold', id: i, rows: part });
    i = end;
  }
  return blocks;
}
