import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import en from '../locales/en.json';
import { readable } from '../api/ApiProvider';
import type { Approval } from '../api/types';
import { isTooComplex } from '../markdown/limits';
import { Markdown } from '../markdown/Markdown';
import { alignText } from '../markdown/sourceMap';
import { SourceView } from '../markdown/SourceView';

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
  const timed = (run: () => void) => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };

  it('shows the name of an image with a broken address', () => {
    expect(html('a ![plan](assets/%E0.png) b', { assetUrl: (path: string) => path })).toContain('plan');
  });

  it('aligns text that is not in the source in linear time', () => {
    const source = `${'\0'.repeat(20_000)}end`;
    expect(timed(() => alignText(`${'\uFFFD'.repeat(20_000)}end`, source, 0, source.length))).toBeLessThan(1_000);
    const odd = 'a'.repeat(20_000);
    expect(timed(() => alignText('\u2603'.repeat(20_000), odd, 0, odd.length))).toBeLessThan(1_000);
    expect(alignText('\uFFFDb', '\0b', 0, 2)).toEqual([0, 1]);
  });

  it.each([
    ['deep quotes', '>'.repeat(3000)],
    ['deep lists', Array.from({ length: 400 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')],
    ['lists on one line', `${'- '.repeat(400)}x`],
    ['a very long table', `| a | b |\n|---|---|\n${'| x | y |\n'.repeat(5000)}`],
    ['a very wide table', `${'|a'.repeat(3000)}|\n`],
  ])('shows the source of a document with %s, with its comments', (_name, content) => {
    const source = `# Title\n\nCommented words\n\n${content}`;
    const start = source.indexOf('Commented');
    let out = '';
    expect(timed(() => (out = html(source, { marks: [{ id: 'c1', n: 1, start, end: start + 9 }] })))).toBeLessThan(2_000);
    expect(out).toContain('cannot be shown with its formatting');
    expect(out).toContain('data-n="1"');
  });

  it('formats what people really write', () => {
    const nested = Array.from({ length: 20 }, (_, i) => `${'  '.repeat(i)}- [ ] ${i + 1}. Task\n${'  '.repeat(i + 1)}> Note`).join('\n');
    expect(isTooComplex(nested)).toBe(false);
    expect(isTooComplex('1. a\n'.repeat(5000))).toBe(false);
    expect(isTooComplex(`${'| x | y |\n'.repeat(900)}\n${'| x | y |\n'.repeat(900)}`)).toBe(false);
    expect(isTooComplex('---\n***\n- - -\n'.repeat(100))).toBe(false);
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
