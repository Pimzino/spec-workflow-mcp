import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { locate, moveTo, readComments } from '../src/host/comments';
import { chooseLanguage, createTexts, LANGUAGES } from '../src/host/i18n';
import { type Edit, possibleLines } from '../src/host/drafts';
import { findNews } from '../src/host/news';
import { plainText } from '../src/host/plain';
import { parseMessage, type ProjectState, type Review } from '../src/shared/protocol';

describe('messages from the page', () => {
  const seen = { summary: 'x'.repeat(2000), affects: '', evidence: '', proposal: '' };
  it('accepts what the page sends', () => {
    expect(parseMessage({ type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseMessage({ type: 'decide', ids: ['a'], decision: 'approve' })).not.toBeNull();
    expect(parseMessage({ type: 'set-task-status', spec: 's', task: '1.2', status: 'blocked' })).not.toBeNull();
    expect(parseMessage({ type: 'decide-discovery', spec: 's', log: 'l', discovery: '1', decision: 'plan-change', seen })).not.toBeNull();
  });

  it.each([
    null, 'ready', [], {}, { type: 'unknown' }, { type: 'constructor' }, { type: '__proto__' },
    { type: 'ready', extra: 1 },
    { type: 'open-review' }, { type: 'open-review', id: 1 }, { type: 'open-review', id: '' }, { type: 'open-review', id: 'x'.repeat(501) },
    { type: 'open-document', spec: 's', archived: false, document: '../secret' },
    { type: 'open-document', spec: 's', archived: 'no', document: 'design' },
    { type: 'open-steering', document: 'env' },
    { type: 'decide', ids: [], decision: 'approve' }, { type: 'decide', ids: 'a', decision: 'approve' }, { type: 'decide', ids: [{}], decision: 'approve' },
    { type: 'decide', ids: ['a'], decision: 'delete' }, { type: 'decide', ids: Array(101).fill('a'), decision: 'approve' },
    { type: 'set-task-status', spec: 's', task: '1', status: 'done' },
    { type: 'decide-discovery', spec: 's', log: 'l', discovery: '1', decision: 'approve', seen }, { type: 'decide-discovery', spec: 's', log: 'l', discovery: 1, decision: 'detail', seen },
    { type: 'decide-discovery', spec: 's', log: 'l', discovery: '1', decision: 'detail', seen, decidedAt: 'x' },
    ...[undefined, null, 'text', {}, { ...seen, proposal: 1 }, { ...seen, more: '' }, { summary: '', affects: '', evidence: '', other: '' }].map((wrong) => ({ type: 'decide-discovery', spec: 's', log: 'l', discovery: '1', decision: 'detail', seen: wrong })),
  ])('refuses %j', (message) => expect(parseMessage(message)).toBeNull());
});

describe('texts from files', () => {
  const formatted = /\[[^\]]+\]\([^)]+\)/;
  it.each(['[a](b)', '[a](https://example.com "tip")', 'x [a](b) [c](d?e=%5B1%5D)', '[[a]](b)'])('are shown as they were written: %s', (text) => {
    expect(plainText(text)).not.toMatch(formatted);
    expect(plainText(text).replaceAll('\u200B', '')).toBe(text);
  });
  it('leaves other texts alone', () => expect(plainText('Cart (v2): [draft] a(b)')).toBe('Cart (v2): [draft] a(b)'));

  it('has only one way to show a message', () => {
    const root = join(import.meta.dirname, '../src');
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))) {
      const code = readFileSync(join(root, file), 'utf8');
      if (!file.endsWith('messages.ts')) expect(code, file).not.toMatch(/\b(?:show(?:\w+Message|InputBox)|withProgress|createInputBox)\b/);
      expect(code, file).not.toMatch(/isTrusted|supportHtml|MarkdownString|appendMarkdown|dangerouslySetInnerHTML|innerHTML/);
    }
  });
});

describe('a comment field that the plus sign opened', () => {
  const text = 'one\ntwo\nthree\nfour\nfive';
  const draft = (...edits: Edit[]) => ({ path: '', text, edits });
  const found = (edits: Edit[], start: number, end: number) => possibleLines(draft(...edits), start, end).map((line) => text.slice(line.start, line.end));

  it('knows its line when text above or below changes', () => {
    expect(found([], 4, 7)).toEqual(['two']);
    expect(found([{ offset: 0, removed: 0, added: 10 }], 24, 28)).toEqual(['four']);
    expect(found([{ offset: 8, removed: 0, added: 5 }], 13, 18)).toEqual(['three']); // directly above
    expect(found([{ offset: 14, removed: 9, added: 0 }], 4, 7)).toEqual(['two']);
    expect(found([{ offset: 4, removed: 4, added: 0 }, { offset: 0, removed: 0, added: 3 }], 13, 17)).toEqual(['four']);
  });
  it('knows its line when only that line was replaced', () => {
    const last = { path: '', text: 'one\n\ntwo\n', edits: [{ offset: 5, removed: 4, added: 9 }] };
    expect(possibleLines(last, 14, 14)).toEqual([{ start: 5, end: 8, number: 3 }]);
  });
  it('names every line that is possible after a larger change', () => {
    expect(found([{ offset: 4, removed: 10, added: 30 }], 34, 38)).toEqual(['two', 'three', 'four']);
  });
  it('works with Windows line ends', () => {
    expect(possibleLines({ path: '', text: 'one\r\ntwo\r\n', edits: [] }, 5, 8)).toEqual([{ start: 5, end: 8, number: 2 }]);
  });
});

describe('comments', () => {
  const comment = (more: object) => ({ id: 'c', type: 'selection' as const, comment: 'x', timestamp: '', ...more });
  const content = 'one\ntwo two\nthree\n';

  it('ignores what is no comment', () => expect(readComments([null, 1, {}, { comment: 5 }])).toEqual([]));
  it('finds the exact place', () => expect(locate(comment({ selectedText: 'two', startOffset: 8, endOffset: 11 }), content)).toEqual({ start: 8, end: 11 }));
  it('searches for the text when the file changed', () => expect(locate(comment({ selectedText: 'three', startOffset: 0, endOffset: 5 }), content)).toEqual({ start: 12, end: 17 }));
  it('moves with its text, and stays when the text is gone', () => {
    const old = comment({ selectedText: 'second', startOffset: 0, endOffset: 6, lineNumber: 1 });
    expect(moveTo(old, 'new\n\nthe second')).toMatchObject({ startOffset: 9, endOffset: 15, lineNumber: 3 });
    expect(moveTo(old, 'nothing')).toEqual(old);
  });
  it('falls back to the line', () => expect(locate(comment({ selectedText: 'gone', lineNumber: 2 }), content)).toEqual({ start: 4, end: 11 }));
  it('has no place for a general comment or a line that is gone', () => {
    expect(locate(comment({ type: 'general' }), content)).toBeNull();
    expect(locate(comment({ lineNumber: 99 }), content)).toBeNull();
  });
});

describe('news', () => {
  const review = (id: string) => ({ id }) as Review;
  const state = (reviews: string[], completed: Record<string, number>): ProjectState => ({
    folder: null, archived: [], steering: [], selected: null,
    reviews: reviews.map(review),
    specs: Object.entries(completed).map(([name, done]) => ({ name, displayName: name, newDiscoveries: 0, taskProgress: { completed: done, total: 9 } })),
  });
  it('reports reviews that were not there before', () => {
    expect(findNews(state(['a'], {}), state(['a', 'b'], {})).reviews.map(({ id }) => id)).toEqual(['b']);
    expect(findNews(state(['a', 'b'], {}), state(['b'], {})).reviews).toEqual([]);
  });
  it('reports a finished task, but not a new or restored spec', () => {
    expect(findNews(state([], { s: 1 }), state([], { s: 2 })).taskDone).toBe(true);
    expect(findNews(state([], { s: 2 }), state([], { s: 1 })).taskDone).toBe(false);
    expect(findNews(state([], {}), state([], { s: 5 })).taskDone).toBe(false);
  });
});

describe('languages', () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'));
  const setting = manifest.contributes.configuration.properties['specWorkflow.language'];
  const titles = (file: string): Record<string, string> => JSON.parse(readFileSync(join(import.meta.dirname, '..', file), 'utf8'));

  it('offers every language it has', () => {
    expect([...setting.enum].sort()).toEqual(['auto', ...LANGUAGES].sort());
    expect(setting.enumDescriptions).toHaveLength(setting.enum.length);
  });
  it('follows the editor, also for a region', () => {
    expect(chooseLanguage('auto', 'pt-br')).toBe('pt');
    expect(chooseLanguage('auto', 'zh-cn')).toBe('zh');
    expect(chooseLanguage('auto', 'nl')).toBe('en');
    expect(chooseLanguage('de', 'fr')).toBe('de');
  });
  it('uses the words of the dashboard', () => {
    expect(createTexts('de').t('status.in-review')).toBe('Review ausstehend');
    expect(createTexts('de').t('host.showLog')).not.toBe('host.showLog');
  });
  it('has every text that the code asks for', () => {
    const { t } = createTexts('en');
    const sources = readdirSync(join(import.meta.dirname, '../src'), { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file));
    const keys = sources.flatMap((file) => [...readFileSync(join(import.meta.dirname, '../src', file), 'utf8').matchAll(/'((?:list|folder|host|nav|ui|status|phase|review|reviews|specs|tasks|logs|overview|steering|table|search|prefs)\.[\w.-]+)'/g)].map((match) => match[1]!));
    expect(keys.length).toBeGreaterThan(80);
    expect([...new Set(keys)].filter((key) => key !== 'tasks.md' && t(key, { count: 1 }) === key)).toEqual([]);
  });
  it('translates the commands and settings into every language', () => {
    const used = [...JSON.stringify(manifest).matchAll(/"%([\w.]+)%"/g)].map((match) => match[1]!);
    for (const language of LANGUAGES) {
      const texts = titles(language === 'en' ? 'package.nls.json' : `package.nls.${language}.json`);
      expect(Object.keys(texts).sort(), language).toEqual([...new Set(used)].sort());
    }
  });
});
