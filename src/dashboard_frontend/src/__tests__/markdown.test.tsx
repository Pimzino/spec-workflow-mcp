import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import en from '../locales/en.json';
import { Markdown } from '../markdown/Markdown';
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

describe('SourceView', () => {
  it('uses the same offsets', () => {
    const source = '# A\n\nline two';
    const out = renderToStaticMarkup(<SourceView source={source} marks={[{ id: 'x', n: 1, start: 5, end: 9 }]} />);
    expect(out).toContain('data-n="1"');
    expectMapped(out, source);
  });
});
