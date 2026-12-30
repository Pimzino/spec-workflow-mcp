import { memo, useMemo } from 'react';
import type { Element } from 'hast';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { numberLast, toSpans, type SourceMark } from './sourceMap';

/** The raw markdown with line numbers. Same marks and the same offsets as the rendered document. */
export const SourceView = memo(function SourceView({ source, marks }: { source: string; marks: SourceMark[] }) {
  return useMemo(() => {
    let at = 0;
    const lines = source.split('\n').map((line): Element => {
      const start = at;
      at += line.length + 1;
      const map = Array.from({ length: line.length }, (_, i) => start + i);
      return {
        type: 'element',
        tagName: 'div',
        properties: line.trim() ? { dataB: `${start}-${start + line.length}` } : {},
        children: toSpans(line, map, marks),
      };
    });
    const root: Element = { type: 'element', tagName: 'div', properties: { className: ['source'] }, children: lines };
    numberLast(root, marks);
    return toJsxRuntime(root, { Fragment, jsx, jsxs });
  }, [source, marks]);
});
