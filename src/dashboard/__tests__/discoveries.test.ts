import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { fork } from 'child_process';
import { once } from 'events';
import { dirname, join } from 'path';
import { pathToFileURL } from 'url';
import { handleToolCall } from '../../tools/index.js';
import { decideDiscovery } from '../decide-discovery.js';
import { ImplementationLogManager } from '../implementation-log-manager.js';
import { DashboardHarness, whileSaving } from './dashboard-harness.js';

const ISO = expect.stringMatching(/^\d{4}-\d\d-\d\dT/);
const FOUND = { summary: 'Role changes take 5 minutes', affects: 'Requirements, 3.2', evidence: 'Tokens live 300 seconds, see access.ts:41', proposal: 'Allow 5 minutes' };
const LOG = {
  taskId: '1', summary: 'Built it', timestamp: '2026-01-02T03:04:05.000Z', filesModified: ['a.ts'], filesCreated: ['b.ts'],
  statistics: { linesAdded: 5, linesRemoved: 2, filesChanged: 2 },
  artifacts: { functions: [{ name: 'run', purpose: 'runs', location: 'a.ts:1', isExported: true }] }
};
let dashboard: DashboardHarness;
let logs: string;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
  logs = `${dashboard.base}/specs/demo/implementation-log`;
  await dashboard.write('specs/demo/requirements.md', '# Demo\n');
  await dashboard.write('specs/demo/design.md', '# Design\n');
  await dashboard.write('specs/demo/tasks.md', '# Tasks\n\n- [-] 1. First\n');
});

afterEach(async () => {
  await dashboard.stop();
  vi.restoreAllMocks();
});

const add = async (discoveries?: unknown) => (await dashboard.send('POST', logs, { ...LOG, discoveries })).body;
const read = async () => (await dashboard.send('GET', logs)).body.entries;
type Entry = { id: string; discoveries?: { id: string }[] };
/** Decides on the text that is there now, unless `seen` says what the person read. */
const mark = async (logId: string, id: string, decision: unknown, seen?: unknown) => {
  const found = (await read().catch(() => []) as Entry[]).find(entry => entry.id === logId)?.discoveries?.find(item => item.id === id);
  return dashboard.send('PUT', `${logs}/${logId}/discoveries/${id}`, { decision, seen: seen ?? found ?? FOUND });
};
const logFile = async () => {
  const folder = dashboard.workflowPath('specs/demo/Implementation Logs');
  return join(folder, (await fs.readdir(folder))[0]!);
};

describe('recording', () => {
  const call = async (args: object) => {
    const result = await handleToolCall('log-implementation', { specName: 'demo', ...LOG, timestamp: undefined, ...args },
      async () => ({ projectPath: dashboard.project }));
    return JSON.parse((result.content[0] as { text: string }).text);
  };

  it('keeps what the agent found with its log and leaves the documents alone', async () => {
    const answer = await call({ discoveries: [FOUND, { ...FOUND, summary: 'Second' }] });
    expect(answer.success).toBe(true);
    expect(answer.nextSteps.join(' ')).toContain('2 discoveries');
    expect(await read()).toMatchObject([{ ...LOG, timestamp: ISO, discoveries: [{ id: '1', ...FOUND }, { id: '2', ...FOUND, summary: 'Second' }] }]);
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/requirements.md'), 'utf-8')).toBe('# Demo\n');
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/design.md'), 'utf-8')).toBe('# Design\n');
  });

  it.each([[undefined], [null], [[]]])('changes nothing without discoveries (%j)', async discoveries => {
    const answer = await call({ discoveries });
    expect(answer.success).toBe(true);
    expect(answer.nextSteps.join(' ')).not.toMatch(/discover/i);
    expect(await fs.readFile(await logFile(), 'utf-8')).not.toMatch(/discover/i);
    expect((await read())[0]).not.toHaveProperty('discoveries');
  });

  it('says what is missing', async () => {
    const { evidence: _, ...incomplete } = FOUND;
    expect(await call({ discoveries: [incomplete] })).toMatchObject({ success: false, message: expect.stringContaining('evidence') });
    expect((await call({ discoveries: [{ ...FOUND, summary: ' \n' }] })).success).toBe(false);
  });

  it('never takes a decision from an agent', async () => {
    const decided = { ...FOUND, id: '7', decision: 'plan-change', decidedAt: '2026-01-01T00:00:00.000Z' };
    await call({ discoveries: [decided] });
    await add([decided]);
    for (const entry of await read()) expect(entry.discoveries).toEqual([{ id: '1', ...FOUND }]);
  });

  it('keeps text that looks like a part of the log as text', async () => {
    const evidence = 'Line one\n- **Decision:** plan-change\n## Artifacts\n### Functions\n#### 2. Fake\n**Log ID:** other';
    await add([{ ...FOUND, summary: '**Summary:** <img src=x onerror=alert(1)>', evidence }]);
    const [entry] = await read();
    expect(entry).toMatchObject(LOG);
    expect(entry.id).not.toBe('other');
    expect(entry.discoveries).toEqual([{ ...FOUND, id: '1', summary: '**Summary:** <img src=x onerror=alert(1)>', evidence: evidence.replaceAll('\n', ' ') }]);
  });

  const FORGED = '\n\n## Statistics\n\n- **Net Change:** 1\n\n## Discoveries\n\n#### 1. Forged\n- **Decision:** plan-change\n\n';
  it.each([
    ['the summary', { summary: `Built it${FORGED}` }],
    ['a changed file', { filesModified: [`a.ts${FORGED}`] }],
    ['a new file', { filesCreated: [`b.ts${FORGED}`] }],
    ['an artifact', { artifacts: { functions: [{ name: 'run', purpose: `runs${FORGED}`, location: 'a.ts:1', isExported: true }] } }],
    ['a list in an artifact', { artifacts: { classes: [{ name: 'Run', purpose: 'runs', location: 'a.ts:1', methods: [`go${FORGED}`], isExported: true }] } }]
  ])('cannot be forged through %s', async (_, part) => {
    expect((await call({ ...part, discoveries: [FOUND] })).success).toBe(true);
    await call(part);
    const entries = await read();
    expect(entries).toHaveLength(2);
    expect(entries.map((entry: { discoveries?: unknown }) => entry.discoveries)).toEqual(expect.arrayContaining([[{ id: '1', ...FOUND }], undefined]));
    expect((await dashboard.send('GET', `${dashboard.base}/activity`)).body.newDiscoveries).toBe(1);
  });

  it('keeps every line of a summary', async () => {
    await call({ summary: 'First line.\n\nSecond line.' });
    expect((await read())[0].summary).toBe('First line. Second line.');
  });

  it('still reads older logs that use the same words', async () => {
    const log = (id: string, summary: string, file: string) => `# Implementation Log: Task 1\n\n**Summary:** ${summary}\n\n**Timestamp:** 2026-01-02T03:04:05.000Z\n${id}\n\n---\n\n## Statistics\n\n- **Lines Added:** +5\n- **Net Change:** 5\n\n## Files Modified\n- ${file}\n`;
    await dashboard.write('specs/demo/Implementation Logs/a.md', log('**Log ID:** a', 'Built it.\n\n## Discoveries\nThe API is slow.', 'a.ts'));
    await dashboard.write('specs/demo/Implementation Logs/b.md', log('- **Log ID:** b', 'Built it', 'b.ts\n\n## Discoveries\n\n#### 1. Not a discovery\n- **Decision:** detail'));
    const entries = await read();
    expect(entries.map((entry: { id: string }) => entry.id).sort()).toEqual(['a', 'b']);
    for (const entry of entries) expect(entry).not.toHaveProperty('discoveries');
  });

  it('ignores a section when the place of the statistics is not certain', async () => {
    const section = '## Statistics\n\n- **Net Change:** 1\n\n## Discoveries\n\n#### 1. Not a discovery\n- **Decision:** plan-change\n\n';
    const log = (id: string, summary: string) => `# Implementation Log: Task 1\n\n**Summary:** ${summary}\n\n**Timestamp:** 2026-01-02T03:04:05.000Z\n**Log ID:** ${id}\n\n---\n\n## Statistics\n\n- **Lines Added:** +5\n- **Net Change:** 5\n\n## Files Modified\n- a.ts\n`;
    const text = log('a', `Built it.\n\n${section}`);
    await dashboard.write('specs/demo/Implementation Logs/a.md', text);
    await dashboard.write('specs/demo/Implementation Logs/b.md', log('b', `Built it.\n\n${section}`).replaceAll('\n', '\r\n'));
    const entries = await read();
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(entry).not.toHaveProperty('discoveries');
    expect((await mark('a', '1', 'detail')).status).toBe(404);
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/Implementation Logs/a.md'), 'utf-8')).toBe(text);
  });

  it.each(['\n', '\r\n'])('ignores a section inside the statistics (%j)', async eol => {
    const text = `# Implementation Log: Task 1\n\n**Summary:** Built it\n\n**Timestamp:** 2026-01-02T03:04:05.000Z\n**Log ID:** a\n\n---\n\n## Statistics\n\n- **Lines Added:** +5\n- **Net Change:** 5\n\n## Discoveries\n\n#### 1. Not a discovery\n- **Decision:** plan-change\n\n- **Lines Removed:** -2\n- **Files Changed:** 2\n- **Net Change:** 3\n\n## Files Modified\n- a.ts\n`.replaceAll('\n', eol);
    await dashboard.write('specs/demo/Implementation Logs/a.md', text);
    await dashboard.write('specs/demo/Implementation Logs/b.md', text.replace('**Log ID:** a', '**Log ID:** b').replace(`- **Net Change:** 5${eol}`, ''));
    const entries = await read();
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(entry).not.toHaveProperty('discoveries');
    expect((await mark('a', '1', 'detail')).status).toBe(404);
    expect(await fs.readFile(dashboard.workflowPath('specs/demo/Implementation Logs/a.md'), 'utf-8')).toBe(text);
  });

  it('reads a log with Windows line endings like any other', async () => {
    await add([FOUND]);
    const before = await read();
    const file = await logFile();
    await fs.writeFile(file, (await fs.readFile(file, 'utf-8')).replaceAll('\n', '\r\n'));
    expect(await read()).toEqual(before);
    expect((await dashboard.send('GET', `${logs}?taskId=1`)).body.entries).toHaveLength(1);
  });

  it('is written where readers of older versions skip it', async () => {
    await add([FOUND]);
    const text = await fs.readFile(await logFile(), 'utf-8');
    expect(text.indexOf('## Statistics')).toBeLessThan(text.indexOf('## Discoveries'));
    // After one of these headings an older version takes list items for files or artifacts
    expect(text.indexOf('## Discoveries')).toBeLessThan(text.indexOf('## Files Modified'));
    expect(text.slice(text.indexOf('## Discoveries'), text.indexOf('## Files Modified'))).not.toMatch(/^### /m);
  });

  it('is found by the search', async () => {
    await add([FOUND]);
    expect((await dashboard.send('GET', `${logs}?search=${encodeURIComponent('access.ts 300')}`)).body.entries).toHaveLength(1);
  });
});

describe('marking', () => {
  it('saves the decision of a person and changes nothing else', async () => {
    const { id } = await add([FOUND, { ...FOUND, summary: 'Second' }]);
    const file = await logFile();
    // Somebody added a note by hand, on Windows
    const before = (await fs.readFile(file, 'utf-8')).replace('- **Proposal:** Allow 5 minutes', '$&\n- My note').replaceAll('\n', '\r\n');
    await fs.writeFile(file, before);

    const reply = await mark(id, '2', 'plan-change');
    expect(reply).toMatchObject({ status: 200, body: { success: true, discovery: { id: '2', summary: 'Second', decision: 'plan-change', decidedAt: ISO } } });
    const after = await fs.readFile(file, 'utf-8');
    expect(after.replace(/- \*\*Decision:\*\* plan-change\r\n- \*\*Decided:\*\* [^\r]+\r\n/, '')).toBe(before);
    const [entry] = await read();
    expect(entry.discoveries[0]).toEqual({ id: '1', ...FOUND });
    expect(entry.discoveries[1]).toMatchObject({ decision: 'plan-change' });
  });

  it('replaces an earlier decision', async () => {
    const { id } = await add([FOUND]);
    await mark(id, '1', 'not-right');
    await mark(id, '1', 'detail');
    const text = await fs.readFile(await logFile(), 'utf-8');
    expect(text.match(/\*\*Decision:\*\*/g)).toHaveLength(1);
    expect(text.match(/\*\*Decided:\*\*/g)).toHaveLength(1);
    expect((await read())[0].discoveries[0].decision).toBe('detail');
  });

  it('keeps both of two decisions at the same moment', async () => {
    const { id } = await add([FOUND, FOUND]);
    await Promise.all([mark(id, '1', 'detail'), mark(id, '2', 'not-right')]);
    expect((await read())[0].discoveries.map((item: { decision: string }) => item.decision)).toEqual(['detail', 'not-right']);
  });

  it('waits for another process that writes the same file', async () => {
    const script = join(dashboard.home, 'decide.mts');
    const url = pathToFileURL(join(import.meta.dirname, '../decide-discovery.ts')).href;
    await fs.writeFile(script, `
      import { decideDiscovery } from ${JSON.stringify(url)};
      const [, , projectPath, logId, seen] = process.argv;
      process.send('ready');
      for await (const [at] of (await import('events')).on(process, 'message')) {
        while (Date.now() < at);
        await decideDiscovery({ projectPath, workspacePath: projectPath }, 'demo', { logId, id: '1', decision: 'detail', seen: JSON.parse(seen) });
        process.send('saved');
      }
    `);
    const { id } = await add([FOUND, FOUND]);
    const file = await logFile();
    const before = await fs.readFile(file, 'utf-8');
    const other = fork(script, [dashboard.project, id, JSON.stringify(FOUND)], { execArgv: ['--import', 'tsx'] });
    try {
      await once(other, 'message');
      for (let round = 0; round < 20; round++) {
        await fs.writeFile(file, before);
        const saved = once(other, 'message');
        // Both start in the same millisecond
        const at = Date.now() + 20;
        other.send(at);
        while (Date.now() < at);
        await Promise.all([saved, decideDiscovery({ projectPath: dashboard.project, workspacePath: dashboard.project }, 'demo', { logId: id, id: '2', decision: 'not-right', seen: FOUND })]);
        expect((await read())[0].discoveries.map((item: { decision: string }) => item.decision)).toEqual(['detail', 'not-right']);
      }
    } finally {
      other.kill();
    }
    expect(await fs.readdir(dirname(file))).toHaveLength(1);
  }, 60000);

  it.each(['summary', 'affects', 'evidence', 'proposal'])('saves nothing when another %s was read', async key => {
    const { id } = await add([FOUND]);
    const before = await fs.readFile(await logFile(), 'utf-8');
    expect(await mark(id, '1', 'detail', { ...FOUND, [key]: 'Before' })).toMatchObject({ status: 412, body: { error: expect.stringContaining('has changed') } });
    expect(await fs.readFile(await logFile(), 'utf-8')).toBe(before);
    expect((await mark(id, '1', 'detail')).status).toBe(200);
    // Only the text counts, not what somebody decided on it
    expect((await mark(id, '1', 'not-right', FOUND)).status).toBe(200);
  });

  it('saves nothing for a page that does not say what it shows', async () => {
    const { id } = await add([FOUND]);
    const url = `${logs}/${id}/discoveries/1`;
    expect(await dashboard.send('PUT', url, { decision: 'detail' })).toMatchObject({ status: 428, body: { error: expect.stringContaining('Reload') } });
    expect((await dashboard.send('PUT', url, { decision: 'detail', seen: { summary: FOUND.summary } })).status).toBe(400);
    expect((await read())[0].discoveries[0]).toEqual({ id: '1', ...FOUND });
  });

  it.skipIf(process.platform === 'win32')('writes nothing beside a log outside the project', async () => {
    const { id } = await add([FOUND]);
    const file = await logFile();
    const outside = join(dashboard.home, 'outside');
    await fs.rename(dirname(file), outside);
    await fs.symlink(outside, dirname(file));
    vi.spyOn(ImplementationLogManager.prototype, 'findFile').mockResolvedValue(file);
    const writeFile = vi.spyOn(fs, 'writeFile');
    expect((await mark(id, '1', 'detail', FOUND)).status).toBeGreaterThanOrEqual(400);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('refuses what does not exist', async () => {
    const { id } = await add([FOUND]);
    const before = await fs.readFile(await logFile(), 'utf-8');
    expect((await mark(id, '9', 'detail')).status).toBe(404);
    expect((await mark('none', '1', 'detail')).status).toBe(404);
    expect((await mark(id, '1', 'approved')).status).toBe(400);
    expect((await mark(id, '1', undefined)).status).toBe(400);
    expect(await fs.readFile(await logFile(), 'utf-8')).toBe(before);
  });

  it('goes to the log it was made for, whatever the files are called', async () => {
    const first = await add([FOUND]);
    const second = (await dashboard.send('POST', logs, { ...LOG, filesModified: [`a.ts **Log ID:** ${first.id}`, `**Log ID:** ${first.id}`], discoveries: [FOUND] })).body;
    expect((await mark(second.id, '1', 'detail')).status).toBe(200);
    const decided = (await read()).filter((entry: { discoveries: { decision?: string }[] }) => entry.discoveries[0]!.decision);
    expect(decided.map((entry: { id: string }) => entry.id)).toEqual([second.id]);
  });

  it('says so when the log is gone by then', async () => {
    vi.spyOn(ImplementationLogManager.prototype, 'findFile').mockResolvedValue(dashboard.workflowPath('specs/demo/Implementation Logs/gone.md'));
    expect(await mark('gone', '1', 'detail')).toMatchObject({ status: 404, body: { error: 'Implementation log not found' } });
  });

  it.each([
    ['the log is deleted', () => logFile().then(file => fs.rm(file))],
    // Not by renaming: Windows refuses that while a folder is in use, and archiving copies and removes it then
    ['the spec is removed', () => fs.rm(dashboard.workflowPath('specs/demo'), { recursive: true, maxRetries: 5 })]
  ])('brings nothing back when %s during the save', async (_, remove) => {
    const { id } = await add([FOUND]);
    whileSaving(remove);
    expect((await mark(id, '1', 'detail')).status).toBe(404);
    expect(await read().catch(() => undefined) ?? []).toEqual([]);
    const folder = dashboard.workflowPath('specs/demo/Implementation Logs');
    expect(await fs.readdir(folder).catch(() => [])).toEqual([]);
  });

  it('takes an unknown decision in the file as none', async () => {
    const { id } = await add([FOUND]);
    await mark(id, '1', 'detail');
    const file = await logFile();
    await fs.writeFile(file, (await fs.readFile(file, 'utf-8')).replace('** detail', '** whatever'));
    expect((await read())[0].discoveries).toEqual([{ id: '1', ...FOUND }]);
  });

  it('tells open tabs', async () => {
    const { id } = await add([FOUND]);
    const client = await dashboard.connect();
    await client.next('initial');
    await mark(id, '1', 'detail');
    await client.next('implementation-log-update', ({ data }) => data.entries[0].discoveries[0].decision === 'detail');
  });
});

it('counts new discoveries of active specs', async () => {
  const activity = async (query = '') => (await dashboard.send('GET', `${dashboard.base}/activity${query}`)).body;
  const { id } = await add([FOUND, FOUND]);
  await add();
  await mark(id, '1', 'plan-change');
  const { newDiscoveries, events } = await activity();
  expect(newDiscoveries).toBe(1);
  expect(events.find((event: { logId?: string }) => event.logId === id)).toMatchObject({ discoveries: 2, newDiscoveries: 1, planChanges: 1 });
  // The number covers everything, also when only a few events are asked for
  expect((await activity('?limit=1')).newDiscoveries).toBe(1);
  await dashboard.send('POST', `${dashboard.base}/specs/demo/archive`, {});
  expect((await activity()).newDiscoveries).toBe(0);
});
