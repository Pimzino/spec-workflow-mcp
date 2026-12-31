import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs, type Stats } from 'fs';
import { getVersion } from '../../core/document-file.js';
import { readProjectFile } from '../project-files.js';
import type { ProjectContext } from '../project-manager.js';
import { DashboardHarness, whileSaving } from './dashboard-harness.js';

let dashboard: DashboardHarness;
const DESIGN = 'specs/demo/design.md';
const path = () => dashboard.workflowPath(DESIGN);
const project = () => ({ projectPath: dashboard.project, workspacePath: dashboard.project }) as ProjectContext;
const put = (document: string, body: object) => dashboard.send('PUT', `${dashboard.base}/${document}`, body);
const open = async () => (await dashboard.send('GET', `${dashboard.base}/specs/demo/all`)).body.design as { content: string; lastModified: string; version: string };

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
  await dashboard.write(DESIGN, '# One');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await dashboard.stop();
});

describe('the version of a document', () => {
  it.each(['replaced', 'written in place'])('belongs to its content when the file is %s before every step of reading it', async how => {
    // The reader follows links and short Windows names first
    const realPath = await fs.realpath(path());
    const { stat, open: openFile, readFile } = fs;
    const changed: string[] = [];
    let second = 0;
    const change = async (step: string) => {
      const target = how === 'replaced' ? `${realPath}.agent` : realPath;
      await fs.writeFile(target, String(++second));
      await fs.utimes(target, second, second);
      if (how === 'replaced') {
        try {
          await fs.rename(target, realPath);
        } catch (error) {
          // Windows may refuse this for an open file, and only then
          if (process.platform !== 'win32' || !step.startsWith('file.')) throw error;
          return;
        }
      }
      changed.push(step);
    };
    const before = async (file: unknown, step: string) => {
      if (String(file) === realPath) await change(step);
    };
    vi.spyOn(fs, 'stat').mockImplementation((async (...args: Parameters<typeof stat>) => (await before(args[0], 'stat'), stat(...args))) as typeof stat);
    vi.spyOn(fs, 'readFile').mockImplementation((async (...args: Parameters<typeof readFile>) => (await before(args[0], 'readFile'), readFile(...args))) as typeof readFile);
    vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
      await before(args[0], 'open');
      const file = await openFile(...args);
      if (String(args[0]) !== realPath) return file;
      const steps = { stat: file.stat.bind(file) as () => Promise<Stats>, readFile: file.readFile.bind(file) as () => Promise<Buffer> };
      const beforeStep = async (step: string) => {
        // Without a pause between two writes in place, no reader could get a whole document
        if (how === 'replaced' || changed.filter(done => done === step).length < 3) await change(step);
      };
      return Object.assign(file, {
        stat: async () => (await beforeStep('file.stat'), steps.stat()),
        readFile: async () => (await beforeStep('file.readFile'), steps.readFile())
      });
    });

    for (let reads = 0; reads < 20; reads++) {
      changed.length = 0;
      const { content, lastModified, version } = await readProjectFile(project(), path());
      expect(changed).toEqual(expect.arrayContaining(['stat', 'open']));
      if (how === 'written in place' || process.platform !== 'win32') expect(changed).toEqual(expect.arrayContaining(['file.stat', 'file.readFile']));
      expect(Date.parse(lastModified)).toBe(Number(content) * 1000);
      expect(version).toBe(getVersion(content));
    }
  });

  it('belongs to its content while another program replaces the file all the time', async () => {
    let running = true;
    const agent = (async () => {
      for (let second = 1; running; second = (second % 1_000_000) + 1) {
        const next = `${path()}.agent`;
        await fs.writeFile(next, String(second));
        await fs.utimes(next, second, second);
        await fs.rename(next, path()).catch(() => {}); // Windows refuses while somebody reads
      }
    })();
    await new Promise(resolve => setTimeout(resolve, 20));
    const wrong: string[] = [];
    try {
      for (let reads = 0; reads < 300;) {
        const document = await readProjectFile(project(), path()).catch(error => {
          // Windows says for a moment that a file is gone while it is replaced
          if (process.platform === 'win32' && error.code === 'ENOENT') return null;
          throw error;
        });
        if (!document) continue;
        reads++;
        const { content, lastModified } = document;
        if (content !== '# One' && Date.parse(lastModified) !== Number(content) * 1000) wrong.push(`${content} ${lastModified}`);
      }
    } finally {
      running = false;
      await agent;
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('belongs to its content while the file is written in place', async () => {
    const openFile = fs.open;
    let written = false;
    vi.spyOn(fs, 'open').mockImplementation(async (...args) => {
      const file = await openFile(...args);
      const read = file.readFile.bind(file) as () => Promise<Buffer>;
      return Object.assign(file, {
        readFile: async () => {
          const bytes = await read();
          if (!written) await fs.appendFile(path(), ' more');
          written = true;
          return bytes;
        }
      });
    });
    const project = { projectPath: dashboard.project, workspacePath: dashboard.project } as ProjectContext;
    const { content, lastModified } = await readProjectFile(project, path());
    expect([content, lastModified]).toEqual(['# One more', (await fs.stat(path())).mtime.toISOString()]);
  });

  it('notices another text with the same time and ignores a new time with the same text', async () => {
    const opened = await open();
    const time = new Date(opened.lastModified);
    await fs.writeFile(path(), '# Two');
    await fs.utimes(path(), time, time);
    expect((await open()).lastModified).toBe(opened.lastModified);
    expect((await put('specs/demo/design', { content: 'mine', version: opened.version })).status).toBe(409);
    expect(await fs.readFile(path(), 'utf-8')).toBe('# Two');

    const again = await open();
    await fs.utimes(path(), new Date(0), new Date(0));
    const saved = await put('specs/demo/design', { content: 'mine', version: again.version });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ version: (await open()).version, lastModified: (await open()).lastModified });
  });

  it('is still checked when the file is gone for a moment while an agent replaces it', async () => {
    const { version } = await open();
    let replaced: Promise<void> | undefined;
    whileSaving(async () => {
      await fs.rm(path());
      replaced = new Promise(resolve => setTimeout(resolve, 25)).then(() => fs.appendFile(path(), '# Agent'));
    });
    const { status } = await put('specs/demo/design', { content: 'mine', version });
    await replaced;
    expect([status, await fs.readFile(path(), 'utf-8')]).toEqual([409, '# Agent']);
  });

  it('after a save is that of the saved text, even if an agent writes right after it', async () => {
    const { version } = await open();
    const rename = fs.rename;
    vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      await rename(from, to);
      if (!String(to).endsWith('design.md')) return;
      await fs.writeFile(path(), '# Agent');
      // A fast computer writes both in the same millisecond. Clients that only know the time cannot tell them apart then.
      await fs.utimes(path(), new Date(), new Date(Date.now() + 1000));
    });
    const saved = await put('specs/demo/design', { content: 'mine', version });
    vi.mocked(fs.rename).mockRestore();
    expect((await put('specs/demo/design', { content: 'mine too', version: saved.body.version })).status).toBe(409);
    expect((await put('specs/demo/design', { content: 'mine too', lastModified: saved.body.lastModified })).status).toBe(409);
    expect(await fs.readFile(path(), 'utf-8')).toBe('# Agent');
  });

  it.skipIf(process.platform === 'win32')('is checked on the file that is replaced, also when a link moves meanwhile', async () => {
    await dashboard.write('specs/demo/a.md', '# One');
    await dashboard.write('specs/demo/b.md', '# One');
    await fs.rm(path());
    await fs.symlink('a.md', path());
    const { version } = await open();
    whileSaving(async () => {
      await dashboard.write('specs/demo/a.md', '# Agent');
      await fs.rm(path());
      await fs.symlink('b.md', path());
    });
    expect((await put('specs/demo/design', { content: 'mine', version })).status).toBe(409);
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/a.md'), 'utf-8')).toBe('# Agent');
  });

  it.each(['version', 'lastModified'] as const)('is checked again right before the file is replaced: %s', async field => {
    await fs.utimes(path(), new Date(0), new Date(0));
    const opened = await open();
    whileSaving(() => fs.appendFile(path(), ' by the agent'));
    expect((await put('specs/demo/design', { content: 'mine', [field]: opened[field] })).status).toBe(409);
    expect(await fs.readFile(path(), 'utf-8')).toBe('# One by the agent');
    expect((await fs.readdir(dashboard.workflowPath('specs/demo')))).toEqual(['design.md']);
  });

  it('is sent for steering documents too', async () => {
    const empty = (await dashboard.send('GET', `${dashboard.base}/steering/tech`)).body;
    expect(empty).toMatchObject({ content: '', version: '' });
    const saved = await put('steering/tech', { content: '# Tech', version: empty.version });
    expect(saved.status).toBe(200);
    expect((await put('steering/tech', { content: 'x', version: empty.version })).status).toBe(409);
    expect((await dashboard.send('GET', `${dashboard.base}/steering/tech`)).body.version).toBe(saved.body.version);
  });
});

it('keeps what an agent writes into tasks.md while a status changes', async () => {
  await dashboard.write('specs/demo/tasks.md', '- [ ] 1. First\n');
  whileSaving(() => fs.appendFile(dashboard.workflowPath('specs/demo/tasks.md'), '- [ ] 2. Second\n'));
  expect((await put('specs/demo/tasks/1/status', { status: 'completed' })).status).toBe(200);
  expect(await fs.readFile(dashboard.workflowPath('specs/demo/tasks.md'), 'utf-8')).toBe('- [x] 1. First\n- [ ] 2. Second\n');
});

it('does not bring tasks.md back when it is deleted while a status changes', async () => {
  const tasks = dashboard.workflowPath('specs/demo/tasks.md');
  await dashboard.write('specs/demo/tasks.md', '- [ ] 1. First\n');
  whileSaving(() => fs.rm(tasks));
  expect((await put('specs/demo/tasks/1/status', { status: 'completed' })).status).toBe(404);
  expect(await fs.readdir(dashboard.workflowPath('specs/demo'))).toEqual(['design.md']);
});

describe('saving into a spec that is gone', () => {
  const gone = { status: 404, body: { error: expect.stringContaining('archived or removed') } };
  const specs = () => fs.readdir(dashboard.workflowPath('specs'));

  it('writes nothing', async () => {
    const { version, lastModified } = await open();
    await dashboard.send('POST', `${dashboard.base}/specs/demo/archive`, {});
    for (const body of [{ content: 'x' }, { content: 'x', version }, { content: 'x', lastModified }]) {
      expect(await put('specs/demo/design', body)).toMatchObject(gone);
    }
    expect(await put('specs/never-there/design', { content: 'x' })).toMatchObject(gone);
    expect(await specs()).toEqual([]);
    expect((await dashboard.send('POST', `${dashboard.base}/specs/demo/unarchive`, {})).status).toBe(200);
  });

  it('writes nothing when that happens during the save', async () => {
    whileSaving(() => fs.rename(dashboard.workflowPath('specs/demo'), dashboard.workflowPath('moved')));
    expect(await put('specs/demo/design', { content: 'x' })).toMatchObject(gone);
    expect(await specs()).toEqual([]);
    expect(await fs.readFile(dashboard.workflowPath('moved/design.md'), 'utf-8')).toBe('# One');
  });

  it('does not stop new documents in a spec that is there, or the first steering document', async () => {
    expect((await put('specs/demo/tasks', { content: '- [ ] 1. First\n', version: '' })).status).toBe(200);
    expect((await put('steering/product', { content: '# Product' })).status).toBe(200);
    expect(await fs.readFile(dashboard.workflowPath('steering/product.md'), 'utf-8')).toBe('# Product');
  });
});
