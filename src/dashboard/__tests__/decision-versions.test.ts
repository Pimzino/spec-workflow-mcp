import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'child_process';
import { promises as fs } from 'fs';
import { join } from 'path';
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
    const next = dashboard.workflowPath('specs/demo/next');
    await fs.writeFile(next, '# Agent');
    const open = fs.open;
    let replaced = false;
    // Replaces the document as soon as the server has read it. Windows only allows that once the file is closed.
    vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
      const file = await open(...args);
      if (!String(args[0]).endsWith('requirements.md')) return file;
      const close = file.close.bind(file);
      return Object.assign(file, {
        close: async () => {
          await close();
          if (!replaced) await fs.rename(next, dashboard.workflowPath(DOCUMENT));
          replaced = true;
        }
      });
    });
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

  it('is checked against the same file that is shown for older requests', async () => {
    await dashboard.writeApproval('old', { filePath: DOCUMENT });
    const { version, content } = await get('/old/content');
    expect(version).toBe(getVersion(content));
    await dashboard.write(DOCUMENT, '# Two');
    expect((await post('old/approve', { version })).status).toBe(409);
  });
});

/** Makes the document unreadable for a number of attempts, as while another program holds it. */
function lock(times = Infinity, code = 'EBUSY') {
  const open = fs.open;
  let left = times;
  return vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
    if (String(args[0]).endsWith('requirements.md') && left-- > 0) throw Object.assign(new Error(code), { code });
    return open(...args);
  });
}
const status = async () => (await dashboard.send('GET', `${dashboard.base}/specs/demo`)).body.phases.requirements.status;

describe('a document that cannot be read', () => {
  it.each(['approve', 'needs-revision'])('stops a decision about a version: %s', async action => {
    const { version } = await get('/one/content');
    const before = await stored();
    await dashboard.write(DOCUMENT, '# Two');
    lock(Infinity, 'EACCES');
    expect(await post(`one/${action}`, { response: 'r', version })).toMatchObject({ status: 423, body: { error: expect.stringContaining('cannot be read') } });
    if (action !== 'needs-revision') {
      expect((await post(`batch/${action}`, { ids: ['one'], versions: { one: version } })).body.failed).toMatchObject([{ id: 'one', reason: 'unreadable' }]);
    }
    vi.mocked(fs.open).mockRestore();
    expect(await stored()).toBe(before);
    expect(await get('/one/snapshots')).toEqual([]);
    expect(await status()).toBe('in-review');
  });

  it('does not matter when that lasts only a moment', async () => {
    const { version } = await get('/one/content');
    lock(2);
    expect((await post('one/approve', { version })).status).toBe(200);
    expect(await get('/one/snapshots')).toMatchObject([{ content: '# One' }]);
  });

  it('stops a decision without a version too', async () => {
    lock();
    for (const action of ['approve', 'needs-revision']) expect((await post(`one/${action}`)).status).toBe(423);
  });

  it('can always be rejected', async () => {
    const { version } = await get('/one/content');
    for (const id of ['two', 'three', 'four']) await dashboard.writeApproval(id);
    lock();
    expect((await post('one/reject')).status).toBe(200);
    expect((await post('two/reject', { version })).status).toBe(200);
    expect((await post('batch/reject', { ids: ['three', 'four'], versions: { four: version } })).body.succeeded).toEqual(['three', 'four']);
    vi.mocked(fs.open).mockRestore();
    expect(await status()).toBe('changes-requested');
  });

  it('says so where the text is shown, and does not hide the review from the list', async () => {
    await post('one/snapshot', {});
    lock();
    for (const path of ['/content', '/diff?from=1']) {
      expect((await dashboard.send('GET', `${dashboard.base}/approvals/one${path}`)).status, path).toBe(423);
    }
    const [review] = await get('');
    expect(review).toMatchObject({ id: 'one', version: null, unknown: 'unreadable' });
  });
});

describe('the checked text', () => {
  const copyWithDates = async (path: string) => {
    const { atime, mtime } = await fs.stat(path);
    await fs.copyFile(path, `${path}.copy`);
    await fs.utimes(`${path}.copy`, atime, mtime);
    await fs.rename(`${path}.copy`, path);
  };

  it('is named in the approval, so its status survives a copy of the project and a failed snapshot', async () => {
    const { version } = await get('/one/content');
    await dashboard.write('approvals/demo/.snapshots', 'not a folder');
    expect((await post('one/approve', { version })).status).toBe(200);
    expect(JSON.parse(await stored()).documentVersion).toBe(version);
    await new Promise(resolve => setTimeout(resolve, 20));
    await copyWithDates(dashboard.workflowPath(DOCUMENT));
    expect(await status()).toBe('approved');

    // An old date does not make another text the approved one
    await dashboard.write(DOCUMENT, '# Unread');
    await fs.utimes(dashboard.workflowPath(DOCUMENT), new Date(0), new Date(0));
    expect(await status()).toBe('draft');
  });

  it('is forgotten when the decision is undone', async () => {
    await post('batch/approve', { ids: ['one'] });
    await post('batch/undo', { ids: ['one'] });
    expect(JSON.parse(await stored())).not.toHaveProperty('documentVersion');
  });

  it('keeps tasks approved while they are worked on, and gives way to a later decision', async () => {
    await dashboard.write('specs/demo/tasks.md', '- [ ] 1. First\n');
    const tasks = async () => (await dashboard.send('GET', `${dashboard.base}/specs/demo`)).body.phases.tasks.status;
    const filePath = '.spec-workflow/specs/demo/tasks.md';
    await dashboard.writeApproval('tasks', { filePath, createdAt: '2026-01-01T00:00:00.000Z' });
    await post('tasks/approve');
    await dashboard.write('specs/demo/tasks.md', '- [x] 1. First\n');
    expect(await tasks()).toBe('approved');
    await dashboard.write('specs/demo/tasks.md', '- [ ] 1. First\n');
    await dashboard.writeApproval('later', { filePath });
    await post('later/needs-revision', { response: 'r' });
    await fs.rm(dashboard.workflowPath('approvals/demo/later.json'));
    expect(await tasks()).toBe('changes-requested');
  });
});

describe.skipIf(process.platform === 'win32')('a named pipe', () => {
  const pipe = async (path: string) => {
    await fs.rm(dashboard.workflowPath(path), { force: true });
    await fs.mkdir(join(dashboard.workflowPath(path), '..'), { recursive: true });
    execFileSync('mkfifo', [dashboard.workflowPath(path)]);
  };

  it('is no document, and blocks neither its project nor another one', async () => {
    const places = [DOCUMENT, 'specs/demo/design.md', 'specs/demo/tasks.md', 'steering/tech.md', 'specs/demo/a.png', 'specs/demo/Implementation Logs/a.md',
      'approvals/demo/pipe.json', 'approvals/demo/.snapshots/requirements.md/metadata.json', 'archive/specs/old/design.md'];
    for (const place of places) await pipe(place);
    const second = join(dashboard.root, 'second');
    await fs.mkdir(join(second, '.spec-workflow', 'specs', 'fine'), { recursive: true });
    const other = (await dashboard.send('POST', '/api/projects/add', { projectPath: second })).body.projectId;

    expect(await get('')).toMatchObject([{ id: 'one', version: '' }]);
    const paths = ['/approvals/one/content', '/approvals/one/snapshots', '/specs', '/specs/archived', '/specs/demo/all', '/specs/demo/tasks/progress', '/specs/demo/assets/a.png',
      '/specs/demo/implementation-log', '/steering/tech', '/tasks', '/activity'];
    const replies = await Promise.all([...paths, ...paths].map(async path => [path, (await dashboard.send('GET', `${dashboard.base}${path}`)).status]));
    expect(replies.filter(([, code]) => code !== 200 && code !== 404)).toEqual([]);
    expect((await dashboard.send('GET', `/api/projects/${other}/specs`)).body).toHaveLength(1);
    expect((await post('one/reject', { response: 'no' })).status).toBe(200);
  }, 20_000);

  it('that takes the place of a file at the last moment is not read either', async () => {
    const stat = fs.stat;
    let swapped = false;
    vi.spyOn(fs, 'stat').mockImplementation((async (...args: Parameters<typeof fs.stat>) => {
      const stats = await stat(...args);
      if (!swapped && String(args[0]).endsWith('requirements.md')) {
        swapped = true;
        await pipe(DOCUMENT);
      }
      return stats;
    }) as typeof fs.stat);
    expect((await dashboard.send('GET', `${dashboard.base}/approvals/one/content`)).status).toBe(404);
    expect(swapped).toBe(true);
  }, 20_000);
});

describe('a request about a folder', () => {
  it('is one without a document', async () => {
    await dashboard.writeApproval('folder', { filePath: '.spec-workflow/specs' });
    await dashboard.writeApproval('folder-2', { filePath: '.spec-workflow/specs' });
    expect((await get('') as { id: string; version: string }[]).find(({ id }) => id === 'folder')?.version).toBe('');
    expect((await dashboard.send('GET', `${dashboard.base}/approvals/folder/content`)).status).toBe(404);
    expect((await post('folder/reject', { response: 'no' })).status).toBe(200);
    expect((await post('batch/approve', { ids: ['folder-2'], versions: { 'folder-2': '' } })).body.succeeded).toEqual(['folder-2']);
  });
});

describe('a document that is missing', () => {
  it('can only be rejected when it was there before', async () => {
    const { version } = await get('/one/content');
    const before = await stored();
    await fs.rm(dashboard.workflowPath(DOCUMENT));
    for (const action of ['approve', 'needs-revision']) {
      expect(await post(`one/${action}`, { version })).toMatchObject({ status: 410, body: { error: expect.stringContaining('missing') } });
    }
    expect((await post('batch/approve', { ids: ['one'], versions: { one: version } })).body.failed).toMatchObject([{ reason: 'missing' }]);
    expect(await stored()).toBe(before);
    expect((await dashboard.send('GET', `${dashboard.base}/approvals/one/content`)).status).toBe(404);
    expect((await post('one/reject', { version })).status).toBe(200);
  });

  it.each([undefined, ''])('can be approved when it was never there, but that is no approval of a later text (%j)', async version => {
    await fs.rm(dashboard.workflowPath(DOCUMENT));
    expect((await get(''))[0].version).toBe('');
    expect((await post('one/approve', { version })).status).toBe(200);
    await dashboard.write(DOCUMENT, '# Unread');
    await fs.utimes(dashboard.workflowPath(DOCUMENT), new Date(0), new Date(0));
    expect(await status()).toBe('draft');
  });
});

it('an approval by another program does not cover a text that came later with an old date', async () => {
  const now = new Date(Date.now() - 1000).toISOString();
  await dashboard.writeApproval('one', { status: 'approved', createdAt: now, respondedAt: now });
  await dashboard.write(DOCUMENT, '# Unread');
  await fs.utimes(dashboard.workflowPath(DOCUMENT), new Date(0), new Date(0));
  expect(await status()).toBe('draft');
});

describe('the list of reviews', () => {
  const versions = async () => Object.fromEntries((await get('') as { id: string; version: string | null }[]).map(({ id, version }) => [id, version]));
  /** Counts how often documents are opened, and how many are open at the same time. */
  function watchReads() {
    const open = fs.open;
    const reads = { count: 0, most: 0 };
    let active = 0;
    vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
      const file = await open(...args);
      if (!String(args[0]).endsWith('.md')) return file;
      reads.count++;
      reads.most = Math.max(reads.most, ++active);
      const close = file.close.bind(file);
      return Object.assign(file, { close: async () => { active--; await close(); } });
    });
    return reads;
  }

  it('reads each document once, one after another, and again only when it changed', async () => {
    for (let index = 0; index < 60; index++) await dashboard.writeApproval(`same-${index}`);
    for (let index = 0; index < 5; index++) {
      await dashboard.write(`specs/demo/doc-${index}.md`, `# ${index}`);
      await dashboard.writeApproval(`other-${index}`, { filePath: `.spec-workflow/specs/demo/doc-${index}.md` });
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    await dashboard.write(DOCUMENT, '# New');
    await dashboard.write('specs/demo/doc-1.md', '# New 1');
    const reads = watchReads();
    const first = await versions();
    expect([first['same-59'], first['other-1']]).toEqual([getVersion('# New'), getVersion('# New 1')]);
    expect(reads.count).toBeLessThanOrEqual(6);
    expect(reads.most).toBe(1);
    reads.count = 0;
    expect(await versions()).toEqual(first);
    expect(reads.count).toBe(0);

    await dashboard.write(DOCUMENT, '# Newer');
    await Promise.all([versions(), versions(), versions()]);
    expect(reads.count).toBeLessThanOrEqual(2);
  });

  it('does not read large documents, and they cannot be decided from it', async () => {
    await dashboard.write(DOCUMENT, '# Large\n'.repeat(300_000));
    const reads = watchReads();
    expect(await versions()).toEqual({ one: null });
    expect(reads.count).toBe(0);
    expect((await get(''))[0].unknown).toBe('too-large');
    expect((await post('batch/approve', { ids: ['one'], versions: {} })).body.failed).toMatchObject([{ id: 'one', reason: 'unknown', error: expect.stringContaining('Open') }]);
    expect(JSON.parse(await stored()).status).toBe('pending');
    const { version } = await get('/one/content');
    expect((await post('batch/approve', { ids: ['one'], versions: { one: version } })).body.succeeded).toEqual(['one']);
  });
});

it('open lists learn the new version of a document', async () => {
  await dashboard.write('steering/tech.md', '# Tech');
  await dashboard.writeApproval('steer', { filePath: '.spec-workflow/steering/tech.md', category: 'steering', categoryName: 'steering' });
  await new Promise(resolve => setTimeout(resolve, 1000));
  const { next } = await dashboard.connect();
  await next('initial');
  const has = (id: string, content: string) => next('approval-update', message => message.data.find((entry: { id: string }) => entry.id === id)?.version === getVersion(content));
  await dashboard.write(DOCUMENT, '# Two');
  await has('one', '# Two');
  await dashboard.write('steering/tech.md', '# Tech 2');
  await has('steer', '# Tech 2');
});

describe('decisions about several documents', () => {
  it('apply to those that are unchanged and name the others', async () => {
    await dashboard.write('specs/demo/design.md', '# Design');
    await dashboard.writeApproval('two', { filePath: '.spec-workflow/specs/demo/design.md' });
    await dashboard.writeApproval('three', { filePath: '.spec-workflow/specs/demo/tasks.md' });
    const list = await get('') as { id: string; version?: string }[];
    const versions = Object.fromEntries(list.map(({ id, version }) => [id, version]));
    expect(versions.three).toBe('');
    await dashboard.write(DOCUMENT, '# Two');

    const { status, body } = await post('batch/approve', { ids: ['one', 'two', 'three', 'none'], versions: { ...versions, none: 'x' } });
    expect({ status, body }).toMatchObject({
      status: 200,
      body: { success: false, succeeded: ['two', 'three'], failed: [{ id: 'one', reason: 'changed', error: expect.stringContaining('changed') }, { id: 'none' }] }
    });
    expect(body.failed[1]).not.toHaveProperty('reason');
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
