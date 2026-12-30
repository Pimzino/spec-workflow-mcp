import { spawn, type ChildProcess } from 'node:child_process';
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Workspace } from '../e2e/seed';
import { Project } from '../src/host/project';

/** The dashboard of this repository, started from its source in a process of its own. */
let root: string;
let url: string;
let server: ChildProcess;

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'swm-both-')));
  const port = await freePort();
  url = `http://127.0.0.1:${port}/api/projects`;
  const repository = join(import.meta.dirname, '../..');
  server = spawn(process.execPath, ['--import', 'tsx', join(repository, 'src/index.ts'), '--dashboard', '--no-open', '--port', String(port)], {
    cwd: repository,
    env: { ...process.env, SPEC_WORKFLOW_HOME: join(root, 'home') },
    stdio: 'ignore',
  });
  await vi.waitUntil(() => fetch(`${url}/list`).then((reply) => reply.ok, () => false), { timeout: 30_000, interval: 200 });
}, 40_000);

afterAll(async () => {
  server.kill();
  await new Promise((resolve) => server.once('exit', resolve));
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

/** What the dashboard says about the design of a spec. */
async function statusInDashboard(folder: string, spec: string): Promise<string> {
  const added = await fetch(`${url}/add`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectPath: folder }) });
  const { projectId } = (await added.json()) as { projectId: string };
  const specs = (await (await fetch(`${url}/${projectId}/specs`)).json()) as { name: string; phases: { design: { status: string } } }[];
  return specs.find(({ name }) => name === spec)!.phases.design.status;
}

it('the dashboard knows which text was approved here, also in a copy of the project', async () => {
  const workspace = new Workspace(join(root, 'shop'));
  await workspace.seed();
  const project = new Project(workspace.folder);
  const { version, content } = await project.getReview('approval_2_gift');
  await project.decide('approval_2_gift', 'approve', version);

  const snapshots = 'approvals/gift-cards/.snapshots/design.md';
  const { snapshots: [entry] } = JSON.parse(await workspace.read(`${snapshots}/metadata.json`));
  expect(JSON.parse(await workspace.read(`${snapshots}/${entry.filename}`))).toMatchObject({ trigger: 'approved', content });
  expect(await statusInDashboard(workspace.folder, 'gift-cards')).toBe('approved');

  // Like cp -a or a restored backup: the same dates, but the files are new
  const copy = join(root, 'copy');
  await cp(workspace.folder, copy, { recursive: true, preserveTimestamps: true });
  expect(await statusInDashboard(copy, 'gift-cards')).toBe('approved');

  // The decision names its text, so it also counts without the snapshot
  await rm(join(copy, '.spec-workflow', ...snapshots.split('/')), { recursive: true });
  expect(await statusInDashboard(copy, 'gift-cards')).toBe('approved');

  // Another text is not approved
  await new Workspace(copy).write('specs/gift-cards/design.md', '# Another design\n');
  expect(await statusInDashboard(copy, 'gift-cards')).toBe('draft');
}, 30_000);
