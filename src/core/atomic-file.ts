import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { hasCode } from './errors.js';

/** A lock is held for milliseconds. One this old belongs to a process that died. */
const STALE_LOCK_MS = 10_000;
const REFUSED_TIMEOUT_MS = 3000;

const queues = new Map<string, Promise<unknown>>();

/** Runs tasks with the same key one after another, within this process. */
export async function runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const current = previous.then(task, task);
  const settled = current.catch(() => {});
  queues.set(key, settled);
  try {
    return await current;
  } finally {
    if (queues.get(key) === settled) queues.delete(key);
  }
}

/** Replaces a file in one step, so a reader never sees half of it. */
export async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const mode = await fs.stat(filePath).then(stats => stats.mode & 0o777, () => undefined);
  try {
    await fs.writeFile(tempPath, content, { encoding: 'utf-8', flag: 'wx', mode });
    await replaceFile(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true });
    throw error;
  }
}

/** Windows refuses to replace a file while another process has it open. That lasts a moment. */
async function replaceFile(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      if (process.platform !== 'win32' || attempt === 10 || !hasCode(error, 'EPERM', 'EACCES', 'EBUSY')) throw error;
      await pause(attempt * 10);
    }
  }
}

/** Like runExclusive, but also keeps out other processes that use this function. */
export function withFileLock<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  return runExclusive(filePath, async () => {
    const lockPath = `${filePath}.lock`;
    const token = randomUUID();
    let refusedSince: number | undefined;
    for (;;) {
      const result = await acquire(lockPath, token);
      if (result === 'acquired') break;
      // A deleted lock file goes away soon. If it does not, this folder may not be written to at all.
      if (result === 'taken') refusedSince = undefined;
      else if (Date.now() - (refusedSince ??= Date.now()) > REFUSED_TIMEOUT_MS) throw result;
      await pause(10 + Math.random() * 30);
    }
    try {
      return await task();
    } finally {
      const holder = await fs.readFile(lockPath, 'utf-8').catch(() => null);
      if (holder === token) await fs.rm(lockPath, { force: true, maxRetries: 5 });
    }
  });
}

/** Returns the error when Windows refuses for a reason that may be temporary. */
async function acquire(lockPath: string, token: string): Promise<'acquired' | 'taken' | Error> {
  try {
    await fs.writeFile(lockPath, token, { flag: 'wx' });
    return 'acquired';
  } catch (error) {
    // Windows reports EPERM while a deleted file is still open somewhere, and also without write permission
    if (process.platform === 'win32' && hasCode(error, 'EPERM')) return error as Error;
    if (!hasCode(error, 'EEXIST')) throw error;
  }

  if (await isStale(lockPath)) {
    const discarded = `${lockPath}.${token}`;
    const moved = await fs.rename(lockPath, discarded).then(() => true, () => false);
    if (moved) {
      // Another waiting process may have replaced the old lock in the meantime. Then give it back.
      if (!(await isStale(discarded))) await fs.link(discarded, lockPath).catch(() => {});
      await fs.rm(discarded, { force: true });
    }
  }
  return 'taken';
}

async function isStale(lockPath: string): Promise<boolean> {
  return fs.stat(lockPath).then(stats => Date.now() - stats.mtimeMs > STALE_LOCK_MS, () => false);
}

function pause(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
