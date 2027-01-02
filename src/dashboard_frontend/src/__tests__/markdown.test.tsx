import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import en from '../locales/en.json';
import { readable } from '../api/ApiProvider';
import type { Approval } from '../api/types';
import { isTooComplex } from '../markdown/limits';
import { hasCodeBlock } from '../markdown/useLowlight';
import { Markdown } from '../markdown/Markdown';
import { alignText } from '../markdown/sourceMap';
import { SourceView } from '../markdown/SourceView';

// Counts how often a document is parsed
vi.mock('react-markdown', async (original) => {
  const actual = await original<typeof import('react-markdown')>();
  return { ...actual, default: vi.fn(actual.default) };
});

beforeAll(async () => {
  await i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: en } } });
});
const html = (source: string, props = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <Markdown source={source} {...props} />
    </MemoryRouter>,
  );

/** Every rendered span must point at the same characters in the source. */
function expectMapped(markup: string, source: string) {
  const spans = [...markup.matchAll(/<span data-s="(\d+)">([^<]*)<\/span>/g)];
  expect(spans.length).toBeGreaterThan(0);
  for (const [, start, text] of spans) {
    const plain = text!.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
    expect(source.slice(Number(start), Number(start) + plain.length)).toBe(plain);
  }
}

/**
 * With 16 times the text, linear work grows 16 times and quadratic work 256 times. The limit is in the middle, so
 * a computer that is four times slower for a moment changes nothing. Counts the processor time of this thread.
 * The sizes take turns, so that a slower moment does not hit all runs of one of them, and the best of each counts.
 */
function expectLinear(size: number, run: (size: number) => unknown) {
  // Windows counts in steps of 16 ms, so repeat until one step makes little difference
  const cost = (n: number) => {
    const start = process.threadCpuUsage();
    for (let runs = 1; ; runs++) {
      run(n);
      const { user, system } = process.threadCpuUsage(start);
      if (user + system >= 60_000) return (user + system) / runs;
    }
  };
  const rounds = Array.from({ length: 5 }, () => [cost(size), cost(16 * size)] as const);
  const [small, large] = [0, 1].map((i) => Math.min(...rounds.map((round) => round[i]!)));
  expect(large! / small!).toBeLessThan(64);
}

describe('Markdown', () => {
  it('treats the document as untrusted', () => {
    const out = html('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![y](https://evil.test/p.png) ![z](data:image/svg+xml;base64,AAAA)');
    expect(out).not.toMatch(/<script|<img|href="javascript|<[a-z][^>]* (?:src|on[a-z]+)=/);
    expect(out).toContain('&lt;script&gt;');
    expectMapped(html('a <b>bold</b>\n\n<!-- note -->'), 'a <b>bold</b>\n\n<!-- note -->');
  });

  it('shows everything that is not HTML after all', () => {
    const text = (source: string) => html(source).replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').trim();
    for (const source of ['under <5% of {x} and {{y}}', 'a Map<string, T> or Promise<T>', 'before <!-- note --> after', '<!-- note -->', 'one<br>two <b>open', '</p> stray', 'export const a = {']) {
      expect(text(source)).toBe(source);
      expectMapped(html(source), source);
    }
    expect(html('<div>\n\nnever closed **bold**')).toContain('<strong>');
  });

  it('resolves images from the assets folder only', () => {
    const assetUrl = (path: string) => `/assets-api/${path}`;
    expect(html('![d](./assets/flow.svg)', { assetUrl })).toContain('src="/assets-api/flow.svg"');
    expect(html('![d](../secret.svg)', { assetUrl })).not.toContain('<img');
    expect(html('![d](assets/a..b/v1..2.svg)', { assetUrl })).toContain('src="/assets-api/a..b/v1..2.svg"');
    for (const path of ['../x.svg', 'a/../../x.svg', '%2e%2e/x.svg', '.%2E/x.svg', '..\\\\x.svg', 'a/..', '..%5Cx.svg', '%2e%2e%2fx.svg']) {
      expect(html(`![d](assets/${path})`, { assetUrl }), path).not.toContain('<img');
    }
  });

  it('maps rendered text to the source', () => {
    const source = '# Title\n\nSome **bold** and `code` text.\n\n> quote\n> more\n\n| A | B |\n|---|---|\n| one | two |\n\n1. first\n   - nested\n\n```ts\nconst a = 1;\n\nlet b;\n```\n';
    expectMapped(html(source), source);
  });

  it('highlights a comment across elements and numbers it once', () => {
    const source = 'Some **bold** text';
    const out = html(source, { marks: [{ id: 'c1', n: 4, start: 3, end: 16 }] });
    expect(out.match(/<mark/g)!.length).toBeGreaterThan(1);
    expect(out.match(/data-n="4"/g)).toHaveLength(1);
    expect(out.match(/tabindex="0"/g)).toHaveLength(1);
  });

  it('names the task states that plain markdown does not know', () => {
    const source = '- [~] 1. Wait for keys\n- [-] 2. Build\n- [x] 3. Done\n';
    const out = html(source);
    expect(out).toContain('>Blocked</span>');
    expect(out).toContain('>In progress</span>');
    expect(out).toContain('type="checkbox"');
    expectMapped(out, source);
  });
});

describe('unusual documents', () => {

  it('shows the name of an image with a broken address', () => {
    expect(html('a ![plan](assets/%E0.png) b', { assetUrl: (path: string) => path })).toContain('plan');
  });

  it('aligns text that is not in the source in linear time', { timeout: 30_000 }, () => {
    expectLinear(2_500, (n) => alignText(`${'\uFFFD'.repeat(n)}end`, `${'\0'.repeat(n)}end`, 0, n + 3));
    expectLinear(2_500, (n) => alignText('\u2603'.repeat(n), 'a'.repeat(n), 0, n));
    expect(alignText('\uFFFDb', '\0b', 0, 2)).toEqual([0, 1]);
  });

  it.each([
    ['deep quotes', '>'.repeat(3000)],
    ['deep lists', Array.from({ length: 400 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')],
    ['lists on one line', `${'- '.repeat(400)}x`],
    ['a very long table', `| a | b |\n|---|---|\n${'| x | y |\n'.repeat(5000)}`],
    ['a table with many cells', `${'|a'.repeat(99)}|\n${'|-'.repeat(99)}|\n${`${'|b'.repeat(99)}|\n`.repeat(60)}`],
    ['a table with many short rows', `${'|a'.repeat(99)}|\n${'|-'.repeat(99)}|\n${'b\n'.repeat(200)}`],
    ['a long table with one column', `| a |\n---\n${'x\n'.repeat(6000)}`],
    ['a long table with old Mac line ends', `| a |\r---\r${'x\r'.repeat(6000)}`],
    ['a list item that never ends', `- a\n${'x\n'.repeat(4000)}`],
    ['a numbered line that is no list', `- a\n${'2. x\n'.repeat(4000)}`],
    ['another kind of number', `1. a\n${'2) x\n'.repeat(4000)}`],
    ['bullets that are too far in', `- a\n${'          - x\n'.repeat(4000)}`],
    ['a quote that never ends', `> a\r\n${'x\r\n'.repeat(4000)}`],
    ['many long list items', `- a\n${'x\n'.repeat(990)}`.repeat(20)],
    ['a long list item after code', `\`\`\`\nx\n\`\`\`\n- a\n${'x\n'.repeat(4000)}`],
    ['a code mark inside HTML', `<!--\n\`\`\`\n-->\n\n- a\n${'x\n'.repeat(4000)}`],
    ['a code mark inside an indented block', ` ~~~\n\`\`\`js\n~~~\n- a\n${'x\n'.repeat(4000)}`],
    ['a code block that ends', `~~~\u2028\n~~~\n- a\n${'x\n'.repeat(4000)}`],
    ['a code mark inside a list item', `- a\n  \`\`\`\n\n- a\n${'x\n'.repeat(4000)}`],
    ['a very wide table', `${'|a'.repeat(3000)}|\n`],
  ])('shows the source of a document with %s, with its comments', (_name, content) => {
    const source = `# Title\n\nCommented words\n\n${content}`;
    const start = source.indexOf('Commented');
    const out = html(source, { marks: [{ id: 'c1', n: 1, start, end: start + 9 }] });
    expect(ReactMarkdown).not.toHaveBeenCalled();
    expect(out).toContain('cannot be shown with its formatting');
    expect(out).toContain('data-n="1"');
  });

  it('parses other documents', () => {
    html('# Title');
    expect(ReactMarkdown).toHaveBeenCalled();
  });

  it('shows a long source in linear time', { timeout: 30_000 }, () => {
    expectLinear(500, (n) => html(`${'>'.repeat(100)}\n${'x\n'.repeat(n)}`));
    expect(ReactMarkdown).not.toHaveBeenCalled();
  });

  it.each(['-', '| ', '> ', ' ', '\t', '`', 'x\n\n', '- x\n', '\r'])('decides about many of %j in linear time', { timeout: 30_000 }, (part) => {
    expectLinear(12_500, (n) => isTooComplex(`|${part.repeat(n)}x`));
  });

  it('formats what people really write', () => {
    const nested = Array.from({ length: 20 }, (_, i) => `${'  '.repeat(i)}- [ ] ${i + 1}. Task\n${'  '.repeat(i + 1)}> Note`).join('\n');
    expect(isTooComplex(nested)).toBe(false);
    expect(isTooComplex('1. a\n'.repeat(5000))).toBe(false);
    expect(isTooComplex(`${'| x | y |\n'.repeat(900)}\n${'| x | y |\n'.repeat(900)}`)).toBe(false);
    expect(isTooComplex('---\n***\n- - -\n'.repeat(100))).toBe(false);
    const row = (cells: number) => `${'| x '.repeat(cells)}|\n`;
    const table = (columns: number, rows: number) => `${row(columns)}${'|---'.repeat(columns)}|\n${row(columns).repeat(rows)}`;
    expect(isTooComplex(table(12, 200))).toBe(false);
    expect(isTooComplex(`${table(4, 10)}\nText\n\n`.repeat(50))).toBe(false);
    expect(isTooComplex(`${table(12, 200)}\n`.repeat(2))).toBe(true);
    expect(isTooComplex(`| a |\n---\n${'x\n'.repeat(500)}`)).toBe(false);
    // Steps with wrapped lines, long lists of every kind, and code
    expect(isTooComplex(Array.from({ length: 3000 }, (_, i) => `${i + 1}. Step\n   goes on\n`).join(''))).toBe(false);
    expect(isTooComplex(Array.from({ length: 3000 }, (_, i) => `${'  '.repeat(i % 5)}- Item\n`).join(''))).toBe(false);
    expect(isTooComplex(`\`\`\`json\n${'  "a": 1,\n'.repeat(900)}\`\`\`\n`.repeat(3))).toBe(false);
    expect(isTooComplex(`\`\`\`\`sql\n${'| x |\n'.repeat(9000)}\`\`\`\n${'- x\n'.repeat(9)}\`\`\`\`\n`)).toBe(false);
    expect(isTooComplex(`~~~\n${'x\n'.repeat(9000)}~~~~\nText\n`)).toBe(false);
    expect(isTooComplex(`${'A wrapped line of an ordinary paragraph.\n'.repeat(60)}\n`.repeat(100))).toBe(false);
    // A list right below a table, and prompts with separators, are not cells
    expect(isTooComplex(`${table(12, 3)}${'- [ ] 1. Task\n'.repeat(900)}`)).toBe(false);
    expect(isTooComplex('- [ ] 1. Task\n  - _Prompt: Role: a | Task: b | Success: c_\n'.repeat(2000))).toBe(false);
  });
});

describe('hasCodeBlock', () => {
  it('finds a language after a fence, also when it is indented', () => {
    for (const source of ['```ts\na\n```', 'a\r\n   ~~~js\r\n', '\t```x']) expect(hasCodeBlock(source)).toBe(true);
    for (const source of ['```\na\n```', 'a ```ts', '']) expect(hasCodeBlock(source)).toBe(false);
  });
  it.each(['\n', '\r', '\r\n', '\u2028', ' ', ' \n', '\t'])('reads many of %j in linear time', { timeout: 30_000 }, (blank) => {
    expectLinear(12_500, (n) => hasCodeBlock(blank.repeat(n)));
  });
});

describe('approvals with odd values', () => {
  it('keeps what can be reviewed and drops the rest', () => {
    const good = { id: 'a', title: 'Fine', status: 'pending', filePath: 'x.md', createdAt: '2026-01-01T00:00:00Z' };
    const odd = { id: 'b', title: { a: 1 }, status: 'pending', filePath: 'specs/shop/design.md', createdAt: 5, categoryName: ['x'] };
    expect(readable([good, odd, null, { id: 7 }, 'text'] as unknown as Approval[])).toEqual([
      { ...good, categoryName: undefined },
      { ...odd, title: 'design.md', createdAt: undefined, categoryName: undefined },
    ]);
  });
});

describe('SourceView', () => {
  it('uses the same offsets', () => {
    const source = '# A\n\nline two';
    const out = renderToStaticMarkup(<SourceView source={source} marks={[{ id: 'x', n: 1, start: 5, end: 9 }]} />);
    expect(out).toContain('data-n="1"');
    expectMapped(out, source);
  });
});
