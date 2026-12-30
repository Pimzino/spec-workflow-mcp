import { describe, expect, it } from 'vitest';
import { applyFormat, restoreLineEndings, withPlainLineEndings, type Format } from '../editor/format';
import { phaseOfTasks } from '../pages/tasks/phases';
import { scheduleName, SCHEDULES, TEMPLATES } from '../pages/automation/jobs';

/** The selection is written as [..] in the text. */
function run(format: Format, marked: string): string {
  const start = marked.indexOf('«');
  const end = marked.indexOf('»') - 1;
  const source = marked.replace(/[«»]/g, '');
  const edit = applyFormat(format, source, start, end);
  const text = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
  const [a, b] = edit.select;
  return `${text.slice(0, a)}«${text.slice(a, b)}»${text.slice(b)}`;
}

describe('applyFormat', () => {
  it.each<[Format, string, string]>([
    ['bold', 'a «word» b', 'a **«word»** b'],
    ['bold', 'a **«word»** b', 'a «word» b'],
    ['code', 'call «run» now', 'call `«run»` now'],
    ['code', '«one\ntwo»', '```«»\none\ntwo\n```'],
    ['link', 'see «docs»', 'see [docs](«https://»)'],
    ['link', 'see «»', 'see [«»](https://)'],
    ['list', 'intro\n«one\ntwo»\nend', 'intro\n«- one\n- two»\nend'],
    ['list', '«- one\n- two»', '«one\ntwo»'],
    ['list', 'one«»', '- one«»'],
  ])('%s: %j', (format, before, after) => expect(run(format, before)).toBe(after));

  it('gives a block exactly one empty line on each side', () => {
    expect(run('table', 'a«»\nb').replace(/[«»]/g, '')).toBe('a\n\n| Column | Column |\n|---|---|\n| Value | Value |\n\nb');
    expect(run('table', 'a\n\n«»').replace(/[«»]/g, '')).toBe('a\n\n| Column | Column |\n|---|---|\n| Value | Value |\n');
    expect(run('mermaid', '«»')).toBe('```mermaid\n«graph LR\n  A[Start] --> B[End]»\n```\n');
  });
});

describe('restoreLineEndings', () => {
  const edit = (original: string, change: (text: string) => string) => restoreLineEndings(original, change(withPlainLineEndings(original)));

  it('returns an unchanged file byte for byte', () => {
    for (const file of ['a\r\nb\r\n', 'a\nb', 'a\r\nb\nc\r\n', 'a\rb', '', '\r\n']) expect(edit(file, (text) => text)).toBe(file);
  });
  it('keeps the endings of the lines that were not touched', () => {
    expect(edit('a\r\nb\nc\r\nd', (text) => text.replace('c', 'C'))).toBe('a\r\nb\nC\r\nd');
    expect(edit('a\r\nb\r\n', (text) => text.replace('a\n', 'a\nnew\n'))).toBe('a\r\nnew\r\nb\r\n');
    expect(edit('a\r\nb', (text) => `${text}\nc`)).toBe('a\r\nb\r\nc');
    expect(edit('a\nb', (text) => `${text}\nc`)).toBe('a\nb\nc');
  });
});

describe('phaseOfTasks', () => {
  it('puts tasks under the heading before them, but not under the title', () => {
    const phases = phaseOfTasks('# Tasks\n\n- [x] 1. First\n\n## Phase 1: Base\r\n- [-] 2. Second\n  - [~] 2.1 Part\n### Later\n* [ ] 3\\. Third\n');
    expect([...phases]).toEqual([['2', 'Phase 1: Base'], ['2.1', 'Phase 1: Base'], ['3', 'Later']]);
  });
});

describe('cleanup schedules', () => {
  it('uses only plain cron fields, which the server accepts', () => {
    for (const cron of Object.values(SCHEDULES)) expect(cron).toMatch(/^[\d*/,]+( [\d*/,]+){4}$/);
    expect(SCHEDULES.weekly).toBe('0 2 * * 0');
  });
  it('names every template schedule', () => {
    for (const { schedule } of Object.values(TEMPLATES).flat()) expect(scheduleName(SCHEDULES[schedule])).toBe(schedule);
    expect(scheduleName('5 4 * * *')).toBeNull();
  });
});
