import { describe, expect, it } from 'vitest';
import { feedbackSummary } from '../lib/feedback';
import { anchor, NEW, toMarks, toNotes, withDrafts } from '../pages/review/comments';
import { alignText, toSpans } from '../markdown/sourceMap';
import { plainQuote, trimRange } from '../markdown/selection';
import type { ReviewComment } from '../api/types';

const comment = (over: Partial<ReviewComment>): ReviewComment => ({ id: 'a', type: 'selection', comment: 'note', timestamp: '', ...over });

describe('alignText', () => {
  it('skips markup, escapes and entities', () => {
    const source = 'a \\* b &lt;c&gt; d';
    const map = alignText('a * b <c> d', source, 0, source.length);
    expect(map.map((i) => source[i])).toEqual(['a', ' ', '*', ' ', 'b', ' ', '&', 'c', '&', ' ', 'd']);
  });

  it('starts inside the backticks of inline code', () => {
    const source = 'use `foo` now';
    expect(alignText('foo', source, 4, 9)).toEqual([5, 6, 7]);
  });

  it('keeps surrogate pairs together', () => {
    const source = '**😀b**';
    expect(alignText('😀b', source, 0, source.length)).toEqual([2, 3, 4]);
  });
});

describe('toSpans', () => {
  it('wraps only the marked part', () => {
    const nodes = toSpans('hello world', Array.from({ length: 11 }, (_, i) => i), [{ id: 'x', start: 6, end: 11 }]);
    expect(nodes.map((n) => n.type === 'element' && n.tagName)).toEqual(['span', 'mark']);
  });
});

describe('comments', () => {
  it('follows the text when the agent moves it', () => {
    expect(anchor(comment({ selectedText: 'basket', startOffset: 0, endOffset: 6 }), 'New intro. basket')).toEqual({ start: 11, end: 17 });
  });

  it('takes the closest place when the text occurs more than once', () => {
    const at = (startOffset: number) => anchor(comment({ selectedText: 'the', startOffset, endOffset: startOffset + 3 }), 'the cart, the list, the end')?.start;
    expect([at(1), at(9), at(12), at(50)]).toEqual([0, 10, 10, 20]);
  });

  it('counts half-typed text as a comment', () => {
    const saved = [comment({ id: 'a', comment: 'Old' }), comment({ id: 'b', comment: 'Same' })];
    const selection = { selectedText: 'cart', startOffset: 1, endOffset: 5 };
    const all = withDrafts(saved, { a: { text: 'New ' }, b: { text: ' ' }, [NEW]: { text: 'More', selection } });
    expect(all.map((c) => c.comment)).toEqual(['New', 'Same', 'More']);
    expect(all[2]).toMatchObject({ type: 'selection', ...selection });
    expect(withDrafts(saved, { [NEW]: { text: '  ' } })).toEqual(saved);
  });

  it('does not guess when the text is gone', () => {
    expect(anchor(comment({ selectedText: 'basket', startOffset: 0, endOffset: 6 }), 'cart')).toBeNull();
  });

  it('numbers comments in reading order and leaves general ones out', () => {
    const notes = toNotes(
      [
        comment({ id: 'late', selectedText: 'two', startOffset: 4, endOffset: 7 }),
        comment({ id: 'early', selectedText: 'one', startOffset: 0, endOffset: 3 }),
        comment({ id: 'general', type: 'general' }),
      ],
      'one two',
    );
    expect(notes.map((n) => [n.comment.id, n.n])).toEqual([['general', undefined], ['early', 1], ['late', 2]]);
    expect(toMarks(notes, null)).toHaveLength(2);
  });

  it('writes the summary the MCP tools already return', () => {
    expect(feedbackSummary([comment({ id: '1', type: 'general', comment: 'Shorter' }), comment({ selectedText: 'x'.repeat(60) })])).toBe(
      `Feedback Summary (2 comments):\n\nGeneral Comments:\n1. Shorter\n\nSpecific Text Comments:\n1. "${'x'.repeat(50)}...": note`,
    );
  });
});

describe('selection helpers', () => {
  it('trims spaces and refuses empty ranges', () => {
    expect(trimRange({ start: 0, end: 5 }, ' ab  ')).toEqual({ start: 1, end: 3 });
    expect(trimRange({ start: 0, end: 2 }, '   ')).toBeNull();
  });
  it('shows a quote without markup', () => {
    expect(plainQuote('- **Purpose:** use `foo`')).toBe('Purpose: use foo');
  });
});
