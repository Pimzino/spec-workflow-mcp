import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { getVersion } from '../../core/document-file.js';
import { DashboardHarness } from './dashboard-harness.js';

const DOCUMENT = 'specs/demo/requirements.md';
let dashboard: DashboardHarness;
const get = async (path: string) => (await dashboard.send('GET', `${dashboard.base}/approvals${path}`)).body;
const post = (path: string, body?: object) => dashboard.send('POST', `${dashboard.base}/approvals/${path}`, body);
const stored = (id = 'one') => fs.readFile(dashboard.workflowPath(`approvals/demo/${id}.json`), 'utf-8');

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
  await dashboard.write(DOCUMENT, '# One');
  await dashboard.writeApproval('one');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await dashboard.stop();
});

describe('a decision', () => {
  it.each(['approve', 'reject', 'needs-revision'])('to %s changes nothing when the document is no longer the one that was read', async action => {
    const { version } = await get('/one/content');
    const before = await stored();
    await dashboard.write(DOCUMENT, '# Two');
    expect(await post(`one/${action}`, { response: 'r', version })).toMatchObject({ status: 409, body: { error: expect.stringContaining('changed') } });
    expect(await stored()).toBe(before);
    expect(await get('/one/snapshots')).toEqual([]);
    expect((await post(`one/${action}`, { response: 'r', version: (await get('/one/content')).version })).status).toBe(200);
  });

  it('keeps exactly the checked text, also when an agent writes in the same moment', async () => {
    const { version } = await get('/one/content');
    const open = fs.open;
    // Replaces the document as soon as the server has read it
    vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
      const file = await open(...args);
      if (String(args[0]).endsWith('requirements.md')) await fs.rename(await other('# Agent'), dashboard.workflowPath(DOCUMENT));
      return file;
    });
    const other = async (content: string) => {
      const path = dashboard.workflowPath('specs/demo/next');
      await fs.writeFile(path, content);
      return path;
    };
    expect((await post('one/approve', { version })).status).toBe(200);
    vi.mocked(fs.open).mockRestore();
    expect(await fs.readFile(dashboard.workflowPath(DOCUMENT), 'utf-8')).toBe('# Agent');
    expect(await get('/one/snapshots')).toMatchObject([{ trigger: 'approved', content: '# One' }]);
    expect((await dashboard.send('GET', `${dashboard.base}/specs/demo`)).body.phases.requirements.status).toBe('draft');
  });

  it('works without a version, as for VS Code', async () => {
    await dashboard.write(DOCUMENT, '# Two');
    expect((await post('one/approve')).status).toBe(200);
    expect(await get('/one/snapshots')).toMatchObject([{ content: '# Two' }]);
    expect((await post('one/approve', { version: 5 })).status).toBe(400);
  });

  it('is still recorded when the document is missing', async () => {
    const { version } = await get('/one/content');
    await fs.rm(dashboard.workflowPath(DOCUMENT));
    expect((await post('one/reject', { version })).status).toBe(200);
    expect(JSON.parse(await stored()).status).toBe('rejected');
  });

  it('is checked against the same file that is shown for older requests', async () => {
    await dashboard.writeApproval('old', { filePath: DOCUMENT });
    const { version, content } = await get('/old/content');
    expect(version).toBe(getVersion(content));
    await dashboard.write(DOCUMENT, '# Two');
    expect((await post('old/approve', { version })).status).toBe(409);
  });
});

describe('decisions about several documents', () => {
  it('apply to those that are unchanged and name the others', async () => {
    await dashboard.write('specs/demo/design.md', '# Design');
    await dashboard.writeApproval('two', { filePath: '.spec-workflow/specs/demo/design.md' });
    await dashboard.writeApproval('three', { filePath: '.spec-workflow/specs/demo/tasks.md' });
    const list = await get('') as { id: string; version?: string }[];
    const versions = Object.fromEntries(list.filter(({ version }) => version).map(({ id, version }) => [id, version]));
    expect(Object.keys(versions).sort()).toEqual(['one', 'two']);
    await dashboard.write(DOCUMENT, '# Two');

    const { status, body } = await post('batch/approve', { ids: ['one', 'two', 'three', 'none'], versions });
    expect({ status, body }).toMatchObject({
      status: 200,
      body: { success: false, succeeded: ['two', 'three'], failed: [{ id: 'one', changed: true, error: expect.stringContaining('changed') }, { id: 'none' }] }
    });
    expect(body.failed[1]).not.toHaveProperty('changed');
    expect(JSON.parse(await stored('one')).status).toBe('pending');
    expect((await post('batch/approve', { ids: ['one'] })).body.succeeded).toEqual(['one']);
    expect((await post('batch/approve', { ids: ['one'], versions: { one: 5 } })).status).toBe(400);
  });
});

it('the version is not written into the request', async () => {
  expect((await get(''))[0].version).toBe(getVersion('# One'));
  await post('one/approve', { version: getVersion('# One') });
  expect(JSON.parse(await stored())).not.toHaveProperty('version');
});
