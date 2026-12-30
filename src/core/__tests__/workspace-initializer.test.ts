import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { SPEC_WORKFLOW_HOME_ENV } from '../global-dir.js';
import { WorkspaceInitializer } from '../workspace-initializer.js';

let temp: string;
let project: string;

beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), 'specwf-init-'));
  project = join(temp, 'project');
  await fs.mkdir(project);
  vi.stubEnv(SPEC_WORKFLOW_HOME_ENV, join(temp, 'home'));
  await fs.mkdir(join(temp, 'home'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(temp, { recursive: true, force: true });
});

const readme = () => join(project, '.spec-workflow', 'user-templates', 'README.md');
const start = () => new WorkspaceInitializer(project, '1.0.0').initializeWorkspace();

it('explains own templates for every default template, without promises that nothing keeps', async () => {
  await start();
  const text = await fs.readFile(readme(), 'utf-8');
  for (const template of await fs.readdir(join(project, '.spec-workflow', 'templates'))) expect(text).toContain(`\`${template}\``);
  expect(text).toContain('Nothing fills in variables');
  expect(text).not.toMatch(/will be replaced|fall back/);
});

it('never replaces a README or a template of the user', async () => {
  await start();
  const own = join(project, '.spec-workflow', 'user-templates', 'design-template.md');
  await fs.writeFile(readme(), 'my notes');
  await fs.writeFile(own, 'my design');
  await start();
  expect(await fs.readFile(readme(), 'utf-8')).toBe('my notes');
  expect(await fs.readFile(own, 'utf-8')).toBe('my design');
});
