import type { Element, ElementContent, Root, RootContent, Text } from 'hast';
import type { createLowlight } from 'lowlight';

export type Lowlight = ReturnType<typeof createLowlight>;

/** A piece of the markdown source. All comments are anchored to source offsets, so every view shows the same ones. */
export interface SourceRange {
  start: number;
  end: number;
}

export interface SourceMark extends SourceRange {
  id: string;
  /** Number shown after the highlight. The draft highlight has none. */
  n?: number;
}

/**
 * For each character of a rendered text, where it sits in the source. The rendered text is the source minus
 * markup, so walking both and skipping what does not match is enough.
 */
export function alignText(text: string, source: string, start: number, end: number): number[] {
  const map: number[] = [];
  // A character that was not found once is not further on either. Without this, a long text of such
  // characters would search the rest of the document for each of them.
  const absent = new Set<string>();
  let at = start;
  for (const char of text) {
    let probe = absent.has(char) ? end : at;
    while (probe < end && !isSame(char, source, probe) && !isEntity(source, probe) && !isSoftBreak(char, source[probe])) probe++;
    if (probe >= end) {
      absent.add(char);
      probe = Math.min(at, end - 1);
    }
    const entity = isSame(char, source, probe) && char !== '&' ? null : isEntity(source, probe);
    for (let i = 0; i < char.length; i++) map.push(probe + (entity ? 0 : i));
    at = probe + (entity ? entity.length : char.length);
  }
  return map;
}

/** Markdown shows a NUL character as the replacement character. */
const isSame = (char: string, source: string, at: number) => source.startsWith(char, at) || (char === '\uFFFD' && source[at] === '\0');
const isEntity = (source: string, at: number) =>
  source[at] === '&' ? (/^&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,30});/i.exec(source.slice(at, at + 34))?.[0] ?? null) : null;
const isSoftBreak = (char: string, source: string | undefined) => char === ' ' && source === '\n';

/** Splits text into spans that map one to one onto the source, and wraps the marked parts in <mark>. */
export function toSpans(text: string, map: number[], marks: SourceMark[]): ElementContent[] {
  const markAt = (pos: number) =>
    marks.filter((m) => pos >= m.start && pos < m.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
  const out: ElementContent[] = [];
  let from = 0;
  while (from < text.length) {
    const start = map[from] ?? 0;
    const mark = markAt(start);
    let to = from + 1;
    while (to < text.length && map[to] === start + (to - from) && markAt(map[to] ?? 0) === mark) to++;
    const span: Element = {
      type: 'element',
      tagName: 'span',
      properties: { dataS: start },
      children: [{ type: 'text', value: text.slice(from, to) }],
    };
    out.push(mark ? wrapMark(span, mark) : span);
    from = to;
  }
  return out;
}

function wrapMark(span: Element, mark: SourceMark): Element {
  return { type: 'element', tagName: 'mark', properties: { dataC: mark.id }, children: [span] };
}

interface Options {
  source: string;
  marks: SourceMark[];
  lowlight?: Lowlight;
  taskLabels: Record<'~' | '-', string>;
}

const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'pre']);
const rangeOf = (node: RootContent) => ({ start: node.position?.start.offset, end: node.position?.end.offset });
const classNames = (el: Element) => (Array.isArray(el.properties.className) ? el.properties.className.map(String) : []);
const langOf = (code: Element) => classNames(code).find((c) => c.startsWith('language-'))?.slice(9);

/** Rehype plugin: ties rendered text to the source and draws the comment highlights. */
export function rehypeSource({ source, marks, lowlight, taskLabels }: Options) {
  const spans = (node: Text, start: number, end: number) => toSpans(node.value, alignText(node.value, source, start, end), marks);

  function codeBlock(pre: Element, code: Element) {
    const { start = 0, end = 0 } = rangeOf(pre);
    const text = code.children[0];
    if (text?.type !== 'text') return;
    if (langOf(code) === 'mermaid') {
      // A diagram has no text to wrap, so the whole figure carries the mark.
      const mark = marks.find((m) => m.start < end && m.end > start);
      if (mark) Object.assign(pre.properties, { dataC: mark.id, dataN: mark.n });
      return;
    }
    // Fenced blocks open with a line that is not content.
    const fenced = /^\s*(`{3}|~{3})/.test(source.slice(start, end));
    const from = fenced ? source.indexOf('\n', start) + 1 : start;
    const map = alignText(text.value, source, from, end);
    const lang = langOf(code);
    if (!lowlight || !lang || !lowlight.registered(lang)) {
      code.children = toSpans(text.value, map, marks);
      return;
    }
    let at = 0;
    const colour = (nodes: RootContent[]): ElementContent[] =>
      nodes.flatMap((node): ElementContent[] => {
        if (node.type === 'text') {
          const piece = toSpans(node.value, map.slice(at, at + node.value.length), marks);
          at += node.value.length;
          return piece;
        }
        return node.type === 'element' ? [{ ...node, children: colour(node.children) }] : [];
      });
    code.children = colour(lowlight.highlight(lang, text.value).children as RootContent[]);
  }

  function walk(parent: Root | Element, inItem: boolean) {
    parent.children = (parent.children as RootContent[]).flatMap((node): RootContent[] => {
      const { start, end } = rangeOf(node);
      if (node.type === 'text') {
        if (start === undefined || end === undefined) return [node];
        const task = inItem && node === parent.children[0] ? /^\[([~-])\]\s+/.exec(node.value) : null;
        if (!task) return spans(node, start, end);
        const rest: Text = { type: 'text', value: node.value.slice(task[0].length) };
        return [taskChip(task[1] as '~' | '-'), ...spans(rest, start + task[0].length, end)];
      }
      // Raw HTML is never rendered. It stays on screen as text, and people can comment on it.
      if ((node.type as string) === 'raw' && start !== undefined && end !== undefined) {
        const { value } = node as unknown as Text;
        return [{ type: 'element', tagName: 'span', properties: { className: ['raw-html'] }, children: spans({ type: 'text', value }, start, end) }];
      }
      if (node.type !== 'element') return [node];
      const first = node.children[0];
      if (BLOCKS.has(node.tagName) && start !== undefined && !(node.tagName === 'li' && hasParagraph(node))) {
        node.properties.dataB = `${start}-${end}`;
      }
      if (node.tagName === 'pre' && first?.type === 'element' && first.tagName === 'code') codeBlock(node, first);
      else walk(node, node.tagName === 'li' || (inItem && node.tagName === 'p'));
      return [node];
    }) as ElementContent[];
  }

  const taskChip = (marker: '~' | '-'): Element => ({
    type: 'element',
    tagName: 'span',
    properties: { className: ['task-chip'], dataTask: marker },
    children: [{ type: 'text', value: taskLabels[marker] }],
  });
  const hasParagraph = (li: Element) => li.children.some((c) => c.type === 'element' && c.tagName === 'p');

  return (tree: Root) => {
    walk(tree, false);
    numberLast(tree, marks);
  };
}

/** A highlight can span several elements. Only the last piece carries the number and only the first takes focus. */
export function numberLast(tree: Root | Element, marks: SourceMark[]) {
  const pieces = new Map<string, Element[]>();
  const collect = (node: Root | RootContent) => {
    if (node.type === 'element' && node.tagName === 'mark') {
      const id = String(node.properties.dataC);
      const list = pieces.get(id);
      if (list) list.push(node);
      else pieces.set(id, [node]);
    }
    if ('children' in node) node.children.forEach((child) => collect(child as RootContent));
  };
  collect(tree);
  for (const mark of marks) {
    const list = pieces.get(mark.id);
    if (!list || mark.n === undefined) continue;
    list.at(-1)!.properties.dataN = mark.n;
    Object.assign(list[0]!.properties, { tabIndex: 0, ariaDescribedBy: [`note-${mark.id}`] });
  }
}
