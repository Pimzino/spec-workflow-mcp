import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf-8');

describe.each(['containers/Dockerfile', 'containers/Dockerfile.prebuilt'])('%s', path => {
  it('contains the changelog that the dashboard shows', () => {
    // The dashboard looks for it next to dist, and .dockerignore leaves out other Markdown files
    expect(read(path).split(/^FROM /m).at(-1)).toMatch(/^COPY CHANGELOG\.md \.\/$/m);
    expect(read('.dockerignore').split(/\r?\n/)).toContain('!CHANGELOG.md');
  });
});
