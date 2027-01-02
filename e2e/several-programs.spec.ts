import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Dashboard } from './helpers/dashboard';
import { call, connect, createFirstAdmin, inDatabase, test as withLogin } from './helpers/login';
import { DIST } from './helpers/program';
import { expect, test } from './helpers/test';

// Each round is a new race. Without one queue for all, several of them go wrong.
const ROUNDS = 40;
const SPEC = 'order-tracking';
type Answer = { ok: boolean; decisions: Record<string, string>; reason?: string };

/** One way to reach a project: its own dashboard, or its own path in the same one. */
async function open(url: string, projectPath: string, headers: Record<string, string> = {}) {
  const added = await call(url, 'POST', '/api/projects/add', headers, { projectPath });
  const base = `/api/projects/${(JSON.parse(added.body) as { projectId: string }).projectId}`;
  const send = async (path: string, body: object): Promise<Answer> => {
    const reply = await call(url, 'POST', `${base}/approvals/batch/${path}`, headers, body);
    expect(reply.status, reply.body).toBe(200);
    const { succeeded, failed, decisions } = JSON.parse(reply.body) as { succeeded: string[]; failed: { reason?: string }[]; decisions: Record<string, string> };
    return { ok: succeeded.length === 1, decisions, reason: failed[0]?.reason };
  };
  return {
    base,
    decide: (id: string, action: 'approve' | 'reject') => send(action, { ids: [id] }),
    undo: (decisions: Record<string, string>) => send('undo', { ids: Object.keys(decisions), decisions }),
  };
}
type Way = Awaited<ReturnType<typeof open>>;

/** Approves one way and rejects the other way at the same moment, again and again. */
async function race(dashboard: Dashboard, ways: [Way, Way]) {
  const { id } = await dashboard.approval('shop', SPEC);
  const rounds = [];
  for (let round = 0; round < ROUNDS; round++) {
    const answers = await Promise.all([ways[0].decide(id, 'approve'), ways[1].decide(id, 'reject')]);
    const { status } = await dashboard.approval('shop', SPEC);
    rounds.push({ won: answers.map(({ ok }) => ok), status, reasons: answers.map(({ reason }) => reason) });
    for (const { ok, decisions } of answers) if (ok) await ways[0].undo(decisions);
  }
  return rounds;
}
const isOne = ({ won, status }: { won: boolean[]; status: string }) => won.filter(Boolean).length === 1 && status === (won[0] ? 'approved' : 'rejected');
const lockOf = (dashboard: Dashboard) => dashboard.path('shop', 'approvals.lock');
const exists = (path: string) => stat(path).then(() => true, () => false);

/** A second dashboard with its own settings, for the same project. VS Code takes part in the same way, with the same code. */
const withSecond = test.extend<{ second: Dashboard }>({
  second: async ({}, use) => {
    const second = await Dashboard.create();
    await second.start();
    await use(second);
    await second.dispose();
  },
});

test('a project under two paths has one decision at the same moment', async ({ dashboard }, testInfo) => {
  await symlink(join(dashboard.root, 'shop'), join(dashboard.root, 'same'), 'junction');
  const ways = await Promise.all(['shop', 'same'].map((name) => open(dashboard.url, join(dashboard.root, name))));
  expect(ways[0]!.base).not.toBe(ways[1]!.base);
  const rounds = await race(dashboard, ways as [Way, Way]);
  await writeFile(testInfo.outputPath('rounds.json'), JSON.stringify(rounds, null, 1));
  expect(rounds.filter((round) => !isOne(round))).toEqual([]);
});

withSecond('two programs save one decision at the same moment', async ({ dashboard, second }, testInfo) => {
  const shop = join(dashboard.root, 'shop');
  const rounds = await race(dashboard, [await open(dashboard.url, shop), await open(second.url, shop)]);
  await writeFile(testInfo.outputPath('rounds.json'), JSON.stringify(rounds, null, 1));
  expect(rounds.filter((round) => !isOne(round))).toEqual([]);
  expect(await exists(lockOf(dashboard))).toBe(false);
});

test('an agent deletes a review, or a person takes its decision back, but not both', async ({ dashboard }, testInfo) => {
  const shop = join(dashboard.root, 'shop');
  const way = await open(dashboard.url, shop);
  const agent = new Client({ name: 'e2e', version: '1.0.0' });
  await agent.connect(new StdioClientTransport({ command: process.execPath, args: [join(DIST, 'cli.js'), shop], env: { ...process.env, SPEC_WORKFLOW_HOME: dashboard.home } as Record<string, string>, stderr: 'ignore' }));
  const rounds = [];
  for (let round = 0; round < ROUNDS; round++) {
    const id = await dashboard.requestApproval('shop', { spec: 'saved-addresses', doc: 'requirements', title: 'Saved addresses', hoursAgo: round });
    const { decisions } = await way.decide(id, 'approve');
    const [undone, answer] = await Promise.all([way.undo(decisions), agent.callTool({ name: 'approvals', arguments: { action: 'delete', approvalId: id } })]);
    const deleted = JSON.stringify(answer).includes('deleted successfully');
    rounds.push({ undone: undone.ok, deleted, isThere: await dashboard.exists('shop', `approvals/saved-addresses/${id}.json`) });
  }
  await agent.close();
  await writeFile(testInfo.outputPath('rounds.json'), JSON.stringify(rounds, null, 1));
  expect(rounds.filter(({ undone, deleted, isThere }) => undone === deleted || isThere !== undone)).toEqual([]);
});

withSecond('everything that changes reviews at once gets an answer, and no lock stays', async ({ dashboard, second }) => {
  const shop = join(dashboard.root, 'shop');
  const ways = [await open(dashboard.url, shop), await open(second.url, shop)];
  const ids = await Promise.all(Array.from({ length: 12 }, (_, index) => dashboard.requestApproval('shop', { spec: 'saved-addresses', doc: 'requirements', title: `Saved ${index}`, hoursAgo: index })));
  const answers = await Promise.all([
    ...ids.map((id, index) => ways[index % 2]!.decide(id, index % 3 ? 'approve' : 'reject')),
    ...ids.map((id) => ways[0]!.decide(id, 'approve')),
  ]);
  expect(answers.filter(({ ok }) => ok)).toHaveLength(ids.length);
  const undone = await Promise.all([
    ...answers.filter(({ ok }) => ok).map(({ decisions }, index) => ways[index % 2]!.undo(decisions)),
    ...(await Promise.all([call(dashboard.url, 'POST', `${ways[0]!.base}/approvals/${ids[0]}/snapshot`, {}, {}), call(second.url, 'POST', `${ways[1]!.base}/specs/gift-cards/archive`, {}, {})])).map(({ status }) => ({ ok: status === 200 })),
  ]);
  expect(undone.filter(({ ok }) => !ok)).toEqual([]);
  expect(await dashboard.exists('shop', 'archive/approvals/gift-cards')).toBe(true);
  expect(await readdir(dashboard.path('shop'))).not.toContainEqual(expect.stringContaining('.lock'));
});

withSecond('a spec and its review stay together when one program archives it and another one restores it', async ({ dashboard, second }, testInfo) => {
  const shop = join(dashboard.root, 'shop');
  const [one, two] = [await open(dashboard.url, shop), await open(second.url, shop)];
  const { id } = await dashboard.approval('shop', SPEC);
  const restore = async () => (await call(second.url, 'POST', `${two.base}/specs/${SPEC}/unarchive`, {}, {})).status === 200;
  // It is not in the archive at first. Without a pause, one try comes in the middle of the move.
  const restoreSoon = async () => {
    for (const from = Date.now(); Date.now() - from < 5000; ) if (await restore()) return true;
    return false;
  };
  const rounds: { archived: number; restored: boolean; active: boolean[] }[] = [];
  while (rounds.length < ROUNDS && rounds.every(({ active }) => active[0] && active[1])) {
    const [archived, restored] = await Promise.all([call(dashboard.url, 'POST', `${one.base}/specs/${SPEC}/archive`, {}, {}), restoreSoon()]);
    const active = [await dashboard.exists('shop', `specs/${SPEC}/requirements.md`), await dashboard.exists('shop', `approvals/${SPEC}/${id}.json`)];
    rounds.push({ archived: archived.status, restored, active });
  }
  await writeFile(testInfo.outputPath('rounds.json'), JSON.stringify(rounds, null, 1));
  expect(rounds.at(-1)).toEqual({ archived: 200, restored: true, active: [true, true] });
});

test('a program that changes a review all the time ends a decision with a true reason', async ({ dashboard }) => {
  test.slow();
  const way = await open(dashboard.url, join(dashboard.root, 'shop'));
  const { id } = await dashboard.approval('shop', SPEC);
  const file = dashboard.path('shop', 'approvals', SPEC, `${id}.json`);
  // To read a large document takes longer than the other program needs to change the review
  await dashboard.write('shop', `specs/${SPEC}/requirements.md`, 'A long line of text.\n'.repeat(2_000_000));
  const meanwhile = async <T>(task: () => Promise<T>) => {
    const writer = spawn(process.execPath, ['-e', `const fs = require('fs'), review = JSON.parse(fs.readFileSync(process.argv[1]));
      for (let n = 0; ; n++) { fs.writeFileSync(process.argv[1] + '.new', JSON.stringify({ ...review, metadata: { n } })); fs.renameSync(process.argv[1] + '.new', process.argv[1]); if (n === 0) console.log('ready'); }`, file], { stdio: ['ignore', 'pipe', 'inherit'] });
    await once(writer.stdout, 'data');
    const result = await task();
    writer.kill('SIGKILL');
    await once(writer, 'exit');
    return result;
  };
  expect(await meanwhile(() => way.decide(id, 'approve'))).toMatchObject({ ok: false, reason: 'busy' });
  expect((await dashboard.approval('shop', SPEC)).status).toBe('pending');
  expect(await way.decide(id, 'approve')).toMatchObject({ ok: true });
});

test('a list waits once for a lock that never goes away, and a folder that is read-only says so', async ({ dashboard }) => {
  const way = await open(dashboard.url, join(dashboard.root, 'shop'));
  const ids = await Promise.all([SPEC, 'gift-cards', 'steering'].map(async (spec) => (await dashboard.approval('shop', spec)).id));
  const approveAll = async () => (JSON.parse((await call(dashboard.url, 'POST', `${way.base}/approvals/batch/approve`, {}, { ids })).body) as { failed: { reason: string }[] }).failed.map(({ reason }) => reason);
  await writeFile(lockOf(dashboard), 'somebody');
  const renewal = setInterval(() => void utimes(lockOf(dashboard), new Date(), new Date()), 1000);
  const from = Date.now();
  expect(await approveAll()).toEqual(['busy', 'busy', 'busy']);
  expect(Date.now() - from).toBeLessThan(40_000);
  clearInterval(renewal);
  await rm(lockOf(dashboard));
  if (process.platform === 'win32' || process.getuid!() === 0) return; // Everybody may write everywhere
  await chmod(dashboard.path('shop'), 0o555);
  expect(await approveAll()).toEqual(['readOnly', 'readOnly', 'readOnly']);
  await chmod(dashboard.path('shop'), 0o755);
  expect(await approveAll()).toEqual([]);
});

test('the job for archived specs looks at them only when it is its turn', async () => {
  // A dashboard in 90 days, because nobody can make a file that the system calls old
  const ahead = 90 * 24 * 3_600_000;
  const clock = `const Now = Date; globalThis.Date = class extends Now { constructor(...given) { super(...(given.length ? given : [Now.now() + ${ahead}])); } static now() { return Now.now() + ${ahead}; } }`;
  const dashboard = await Dashboard.create({ NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(clock)}` });
  try {
    await dashboard.start();
    const file = 'archive/specs/old-login/requirements.md';
    await dashboard.write('shop', file, 'Old text');
    await open(dashboard.url, join(dashboard.root, 'shop'));
    const job = { id: 'tidy', name: 'Tidy', type: 'cleanup-archived-specs', enabled: false, config: { daysOld: 30 }, schedule: '0 0 * * *' };
    expect((await call(dashboard.url, 'POST', '/api/jobs', {}, job)).status).toBe(200);
    const run = () => call(dashboard.url, 'POST', '/api/jobs/tidy/run', {}, {});
    const touch = (path: string) => utimes(path, new Date(Date.now() + ahead), new Date(Date.now() + ahead));
    // Somebody restores the spec, edits it and archives it again, and the job waits for that
    await writeFile(lockOf(dashboard), 'somebody');
    await touch(lockOf(dashboard));
    const waiting = run();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await dashboard.write('shop', file, 'New text');
    await touch(dashboard.path('shop', ...file.split('/')));
    await rm(lockOf(dashboard));
    expect((await waiting).status).toBe(200);
    expect(await dashboard.read('shop', file)).toBe('New text');

    await dashboard.write('shop', file, 'Nobody came back to it');
    expect((await run()).status).toBe(200);
    expect(await dashboard.exists('shop', file)).toBe(false);
  } finally {
    await dashboard.dispose();
  }
});

test('a request cannot take the place of the lock', async ({ dashboard }) => {
  const shop = join(dashboard.root, 'shop');
  const way = await open(dashboard.url, shop);
  const agent = await connect(dashboard.url);
  for (const categoryName of ['approvals.lock', 'changes.lock', 'approvals']) {
    await agent.callTool({ name: 'approvals', arguments: { projectPath: shop, action: 'request', title: 'Gift cards', filePath: '.spec-workflow/specs/gift-cards/design.md', type: 'document', category: 'spec', categoryName } });
  }
  await agent.close();
  expect(await way.decide((await dashboard.approval('shop', SPEC)).id, 'approve')).toMatchObject({ ok: true });
});

test.describe('a lock that never goes away', () => {
  test.use({ allowErrors: [/504/] });

  test('ends the wait with a reason, and both a decision and an undo can be tried again', async ({ page, dashboard }, testInfo) => {
    test.slow(); // Each wait takes 30 seconds
    const messages = page.getByRole('region', { name: 'Messages' });
    const reason = 'Another program is changing the reviews right now. Try again in a moment.';
    const approve = () => page.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Approve' }).click();
    const whileLocked = async (action: () => Promise<void>, path: string) => {
      await writeFile(lockOf(dashboard), 'somebody');
      const renewal = setInterval(() => void utimes(lockOf(dashboard), new Date(), new Date()), 1000);
      const answer = page.waitForResponse(path);
      await action();
      const status = (await answer).status();
      clearInterval(renewal);
      await expect(messages).toContainText(reason);
      await rm(lockOf(dashboard));
      return status;
    };
    await page.goto(`/reviews/${(await dashboard.approval('shop', SPEC)).id}`);
    expect(await whileLocked(approve, '**/approve')).toBe(504);
    await page.screenshot({ path: testInfo.outputPath('busy.png'), animations: 'disabled' });
    expect((await dashboard.approval('shop', SPEC)).status).toBe('pending');
    await messages.getByRole('button', { name: 'Dismiss' }).click();
    await approve();
    await expect(messages).toContainText('Approved');

    const undo = () => messages.getByRole('button', { name: 'Undo' }).click();
    await whileLocked(undo, '**/batch/undo');
    expect((await dashboard.approval('shop', SPEC)).status).toBe('approved');
    await undo();
    await expect.poll(async () => (await dashboard.approval('shop', SPEC)).status).toBe('pending');
  });
});

test('a lock of another computer that is gone delays a decision by seconds only', async ({ dashboard }) => {
  const way = await open(dashboard.url, join(dashboard.root, 'shop'));
  await writeFile(lockOf(dashboard), JSON.stringify({ pid: 1, host: 'another-computer', token: 'x' }));
  // It counts as given up after 10 seconds. Most of them have passed here.
  const then = new Date(Date.now() - 7000);
  await utimes(lockOf(dashboard), then, then);
  const from = Date.now();
  expect(await way.decide((await dashboard.approval('shop', SPEC)).id, 'approve')).toMatchObject({ ok: true });
  expect(Date.now() - from).toBeGreaterThan(2000);
  expect(Date.now() - from).toBeLessThan(6000);
  expect(await exists(lockOf(dashboard))).toBe(false);
});

withLogin.describe('with accounts', () => {
  withLogin.use({ args: ['--auth', 'accounts'] });

  withLogin('a dashboard that was killed while it saved a decision does not block the next one', async ({ dashboard, browser }) => {
    const admin = await createFirstAdmin(browser, dashboard);
    const shop = join(dashboard.root, 'shop');
    const way = await open(dashboard.url, shop, await admin.headers());
    const { id } = await dashboard.approval('shop', SPEC);
    const db = new DatabaseSync(join(dashboard.home, 'auth.db'));
    db.exec('BEGIN IMMEDIATE'); // So that it is in the middle of it for a while
    const lost = way.decide(id, 'reject').catch(() => 'lost');
    await expect.poll(() => exists(lockOf(dashboard)), { intervals: [20] }).toBe(true);
    dashboard.signal('SIGKILL');
    expect(await lost).toBe('lost');
    db.close();
    expect(await exists(lockOf(dashboard))).toBe(true);

    const second = await Dashboard.create();
    try {
      await second.start();
      const other = await open(second.url, shop);
      const from = Date.now();
      expect(await other.decide(id, 'approve')).toMatchObject({ ok: true });
      expect(Date.now() - from).toBeLessThan(2000);
      expect((await dashboard.approval('shop', SPEC)).status).toBe('approved');
    } finally {
      await second.dispose();
    }
  });

  withLogin('a dashboard that was killed after the history and before the review leaves no decision that nobody made', async ({ dashboard, browser }) => {
    const admin = await createFirstAdmin(browser, dashboard);
    const headers = await admin.headers();
    const way = await open(dashboard.url, join(dashboard.root, 'shop'), headers);
    const { id } = await dashboard.approval('shop', SPEC);
    const rows = () => inDatabase(dashboard, (db) => db.prepare("SELECT action FROM review WHERE approvalId = ? ORDER BY id").all(id).map(({ action }) => action));
    const shown = async () => (JSON.parse((await call(dashboard.url, 'GET', `${way.base}/activity`, headers)).body) as { events: { type: string; approvalId?: string }[] }).events.filter(({ type, approvalId }) => type === 'review-decided' && approvalId === id).length;
    // A document with many versions takes a while to get one more, and that is between the two
    const snapshots = Array.from({ length: 300_000 }, (_, index) => ({ version: index + 1, filename: 'snapshot-001.json', timestamp: '2027-01-01T00:00:00.000Z', trigger: 'manual', approvalId: 'x', approvalTitle: 'x' }));
    const metadata = JSON.stringify({ filePath: `.spec-workflow/specs/${SPEC}/requirements.md`, currentVersion: snapshots.length, snapshots });
    await dashboard.write('shop', `approvals/${SPEC}/.snapshots/requirements.md/metadata.json`, metadata);

    const lost = way.decide(id, 'approve').catch(() => 'lost');
    await expect.poll(rows, { intervals: [1] }).toEqual(['approved']);
    dashboard.signal('SIGKILL');
    expect(await lost).toBe('lost');
    expect([(await dashboard.approval('shop', SPEC)).status, rows()]).toEqual(['pending', ['approved']]);
    await dashboard.start();
    expect([await shown(), rows()]).toEqual([0, []]);

    // Killed a moment later, it was saved, so the entry has to stay
    expect(await way.decide(id, 'approve')).toMatchObject({ ok: true });
    await dashboard.stop();
    inDatabase(dashboard, (db) => db.prepare("UPDATE review SET project = 'unsaved: ' || project WHERE approvalId = ?").run(id));
    await dashboard.start();
    expect([await shown(), rows()]).toEqual([1, ['approved']]);

    // Another program is still saving it: neither a command nor somebody who looks may take its entry away
    const approved = await dashboard.read('shop', `approvals/${SPEC}/${id}.json`);
    const change = (sql: string) => inDatabase(dashboard, (db) => db.prepare(sql).run(id));
    await writeFile(lockOf(dashboard), 'another program');
    change("UPDATE review SET project = 'unsaved: ' || project WHERE approvalId = ?");
    await dashboard.write('shop', `approvals/${SPEC}/${id}.json`, JSON.stringify({ ...JSON.parse(approved), status: 'pending', respondedAt: undefined }));
    expect(dashboard.run(['--auth-link', 'priya'])).toMatchObject({ code: 0 });
    expect(rows()).toEqual(['approved']);
    const looking = shown();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await dashboard.write('shop', `approvals/${SPEC}/${id}.json`, approved);
    change("UPDATE review SET project = substr(project, 10) WHERE approvalId = ?");
    await rm(lockOf(dashboard));
    expect([await looking, rows()]).toEqual([1, ['approved']]);
  });

  withLogin('an entry that was left over goes only when the change was certainly not saved', async ({ dashboard, browser }, testInfo) => {
    const admin = await createFirstAdmin(browser, dashboard);
    const headers = await admin.headers();
    const way = await open(dashboard.url, join(dashboard.root, 'shop'), headers);
    const times = ['2027-01-01T01:00:00.000Z', '2027-01-01T02:00:00.000Z', '2027-01-01T03:00:00.000Z'] as const;
    const pending = { status: 'pending' };
    const decided = (status: string, at: string) => ({ status, respondedAt: at });
    // Each entry is an action and its time. The first one is left over, and the review is as in `file`.
    const cases: Record<string, { entries: [action: string, at: string][]; file: object | string | null; stays: boolean }> = {
      'approved, and saved': { entries: [['approved', times[0]]], file: decided('approved', times[0]), stays: true },
      'approved, and saved with another title since': { entries: [['approved', times[0]]], file: { ...decided('approved', times[0]), title: 'Other' }, stays: true },
      'approved, and pending': { entries: [['approved', times[0]]], file: pending, stays: false },
      'approved, and VS Code rejected it later': { entries: [['approved', times[0]]], file: decided('rejected', times[1]), stays: false },
      'approved, and the review is gone': { entries: [['approved', times[0]]], file: null, stays: true },
      'approved, and nobody can read the review': { entries: [['approved', times[0]]], file: '{', stays: true },
      'approved, then undone': { entries: [['approved', times[0]], ['undone', times[1]]], file: pending, stays: true },
      'approved, then rejected without an undo': { entries: [['approved', times[0]], ['rejected', times[1]]], file: decided('rejected', times[1]), stays: false },
      'undone, and pending': { entries: [['undone', times[1]]], file: pending, stays: true },
      'undone, and still approved': { entries: [['undone', times[1]]], file: decided('approved', times[0]), stays: false },
      'undone, and VS Code rejected it later': { entries: [['undone', times[1]]], file: decided('rejected', times[2]), stays: true },
      'undone, and the review is gone': { entries: [['undone', times[1]]], file: null, stays: true },
      'undone, then rejected': { entries: [['undone', times[1]], ['rejected', times[2]]], file: decided('rejected', times[2]), stays: true },
      'requested': { entries: [['requested', times[0]]], file: pending, stays: true },
    };
    const names = Object.keys(cases);
    for (const [index, { file }] of Object.values(cases).entries()) {
      const review = { id: `left_${index}`, title: 'Left', filePath: '.spec-workflow/specs/saved-addresses/requirements.md', type: 'document', createdAt: times[0], category: 'spec', categoryName: 'saved-addresses' };
      if (file) await dashboard.write('shop', `approvals/saved-addresses/left_${index}.json`, typeof file === 'string' ? file : JSON.stringify({ ...review, ...file }));
    }
    const shop = join(dashboard.root, 'shop');
    inDatabase(dashboard, (db) => {
      const insert = db.prepare("INSERT INTO review (project, approvalId, action, at, title, filePath, category, categoryName, userId, person) VALUES (?, ?, ?, ?, 'Left', '.spec-workflow/specs/saved-addresses/requirements.md', 'spec', 'saved-addresses', 'x', 'Priya Shah')");
      // A copy of the project has the same review IDs, and says nothing about this one
      insert.run(`${shop}-copy`, 'left_2', 'undone', times[1]);
      for (const [index, { entries }] of Object.values(cases).entries()) for (const [position, [action, at]] of entries.entries()) insert.run(`${position ? '' : 'unsaved: '}${shop}`, `left_${index}`, action, at);
    });
    expect((await call(dashboard.url, 'GET', `${way.base}/activity`, headers)).status).toBe(200);
    const stays = inDatabase(dashboard, (db) => Object.values(cases).map(({ entries: [first] }, index) => db.prepare('SELECT 1 FROM review WHERE project = ? AND approvalId = ? AND action = ? AND at = ?').get(shop, `left_${index}`, ...first!) !== undefined));
    await writeFile(testInfo.outputPath('stays.json'), JSON.stringify(Object.fromEntries(names.map((name, index) => [name, stays[index]])), null, 1));
    expect(Object.fromEntries(names.map((name, index) => [name, stays[index]]))).toEqual(Object.fromEntries(names.map((name) => [name, cases[name]!.stays])));
    expect(inDatabase(dashboard, (db) => db.prepare("SELECT COUNT(*) AS n FROM review WHERE project LIKE 'unsaved: %'").get()!.n)).toBe(0);
  });

  withLogin('the history of a project names the person under each of its paths', async ({ dashboard, browser }) => {
    const admin = await createFirstAdmin(browser, dashboard);
    await mkdir(join(dashboard.root, 'links'));
    await symlink(join(dashboard.root, 'shop'), join(dashboard.root, 'links', 'same'), 'junction');
    const headers = await admin.headers();
    const [real, same] = [await open(dashboard.url, join(dashboard.root, 'shop'), headers), await open(dashboard.url, join(dashboard.root, 'links', 'same'), headers)];
    const { id } = await dashboard.approval('shop', SPEC);
    expect(await same.decide(id, 'approve')).toMatchObject({ ok: true });
    for (const { base } of [real, same]) {
      const { events } = JSON.parse((await call(dashboard.url, 'GET', `${base}/activity`, headers)).body) as { events: { type: string; approvalId?: string; who?: { person: string } | null }[] };
      expect(events.filter(({ type, approvalId }) => type === 'review-decided' && approvalId === id).map(({ who }) => who?.person)).toEqual(['Priya Shah']);
    }
  });
});
