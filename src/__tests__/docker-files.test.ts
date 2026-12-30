import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf-8');

describe.each(['containers/Dockerfile', 'containers/Dockerfile.prebuilt'])('%s', path => {
  it('contains the changelog that the dashboard shows', () => {
    // The dashboard looks for it next to dist, and .dockerignore leaves out other Markdown files
    expect(read(path).split(/^FROM /m).at(-1)).toMatch(/^COPY CHANGELOG\.md \.\/$/m);
    expect(read('.dockerignore').split(/\r?\n/)).toContain('!CHANGELOG.md');
  });

  it('starts the dashboard without a project, because it shows all of them', () => {
    expect(read(path)).toMatch(/^CMD node \/app\/dist\/index\.js --dashboard --port \$\{DASHBOARD_PORT:-5000\}$/m);
  });
});

it.each(['docker-compose.yml', '.env.example', 'Dockerfile', 'Dockerfile.prebuilt'])('%s offers no setting that does nothing', file => {
  expect(read(`containers/${file}`)).not.toContain('SPEC_WORKFLOW_PATH');
});

it('Docker opens the dashboard on the port that it tells the agents', () => {
  expect(read('containers/docker-compose.yml')).toContain(':${DASHBOARD_PORT:-5000}:${DASHBOARD_PORT:-5000}"');
});
