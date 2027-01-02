import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { basename, dirname, join } from 'path';
import { readProjectText } from './document-file.js';
import { hasCode, UserError } from './errors.js';
import { identifyProcess, isProcessGone, type ProcessIdentity } from './process-identity.js';

/** Whoever holds a lock renews it. One this old, or dated this far ahead, belongs to a process that died. */
const STALE_LOCK_MS = 10_000;
const REFUSED_TIMEOUT_MS = 3000;
/** Others wait for this long. After that, somebody holds the lock who never lets go. */
const WAIT_TIMEOUT_MS = 30_000;
/** What is written into a lock is much shorter. */
const MAX_LOCK_BYTES = 4096;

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

/**
 * Replaces a file in one step, so a reader never sees half of it. `beforeReplace` can still stop that by
 * throwing. Returns the modification time of what was written here, whatever happens to the file next.
 */
export async function writeFileAtomic(filePath: string, content: string, beforeReplace?: () => Promise<void>): Promise<Date> {
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const mode = await fs.stat(filePath).then(stats => stats.mode & 0o777, () => undefined);
  try {
    await fs.writeFile(tempPath, content, { encoding: 'utf-8', flag: 'wx', mode });
    const { mtime } = await fs.stat(tempPath);
    await beforeReplace?.();
    await replaceFile(tempPath, filePath);
    return mtime;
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

/** Like runExclusive, but also keeps out other processes that use this function. `check` runs before each try and can stop it by throwing. */
export function withFileLock<T>(filePath: string, task: () => Promise<T>, check?: () => Promise<unknown>): Promise<T> {
  const askedAt = Date.now();
  return runExclusive(filePath, async () => {
    const lockPath = `${filePath}.lock`;
    const owner = describeOwner();
    let refusedSince: number | undefined;
    for (;;) {
      await check?.();
      const result = await acquire(lockPath, owner);
      if (result === 'acquired') break;
      // A deleted lock file goes away soon. If it does not, this folder may not be written to at all.
      if (result === 'taken') refusedSince = undefined;
      else if (Date.now() - (refusedSince ??= Date.now()) > REFUSED_TIMEOUT_MS) throw result;
      if (Date.now() - askedAt > WAIT_TIMEOUT_MS) throw new UserError('Another program is changing the same data. Nothing was saved. Try again in a moment.', 504);
      await pause(10 + Math.random() * 30);
    }
    // To copy a large spec to another disk takes a while. Without the file, somebody has taken over, and that is not for this to repair.
    const renewal = setInterval(() => void fs.lutimes(lockPath, new Date(), new Date()).catch(() => {}), STALE_LOCK_MS / 4);
    try {
      return await task();
    } finally {
      clearInterval(renewal);
      await release(lockPath, owner);
    }
  });
}

/** Returns the error when Windows refuses for a reason that may be temporary. */
async function acquire(lockPath: string, owner: string): Promise<'acquired' | 'taken' | Error> {
  try {
    await fs.writeFile(lockPath, owner, { flag: 'wx' });
    return 'acquired';
  } catch (error) {
    // Nothing here makes a folder with this name, so it is not for this code to delete
    if (await fs.lstat(lockPath).then(stats => stats.isDirectory(), () => false)) {
      throw new UserError(`Nothing was saved, because there is a folder named ${join(basename(dirname(lockPath)), basename(lockPath))}. Delete it and try again.`, 409);
    }
    // Windows reports EPERM while a deleted file is still open somewhere, and also without write permission
    if (process.platform === 'win32' && hasCode(error, 'EPERM')) return error as Error;
    if (!hasCode(error, 'EEXIST')) throw error;
  }

  // Removing an abandoned lock needs a lock of its own. Without it, a slow process could remove
  // the new lock of a process that was faster. It is looked at again, because it may be a new one by now.
  if (await isAbandoned(lockPath)) {
    const takeoverPath = `${lockPath}.takeover`;
    if (await acquire(takeoverPath, owner) === 'acquired') {
      try {
        if (await isAbandoned(lockPath)) await fs.rm(lockPath, { force: true, maxRetries: 5 });
      } finally {
        await release(takeoverPath, owner);
      }
    }
  }
  return 'taken';
}

async function release(lockPath: string, owner: string): Promise<void> {
  if (await readOwner(lockPath).catch(() => null) === owner) await fs.rm(lockPath, { force: true, maxRetries: 5 });
}

/** Null for anything that is not a lock file. Links are not followed. */
async function readOwner(lockPath: string): Promise<string | null> {
  const stats = await fs.lstat(lockPath);
  return stats.isFile() && stats.size <= MAX_LOCK_BYTES ? readProjectText(lockPath) : null;
}

async function isAbandoned(lockPath: string): Promise<boolean> {
  try {
    // Its age counts first: what is in a project can have this name and still not be a lock, or not be readable
    const { mtimeMs } = await fs.lstat(lockPath);
    if (Math.abs(Date.now() - mtimeMs) > STALE_LOCK_MS) return true;
    const owner = await readOwner(lockPath);
    // The owner may have released the lock and stopped since it was read. Then the lock is somebody else's now.
    return owner !== null && isOwnerGone(owner) && await readOwner(lockPath) === owner;
  } catch {
    return false;
  }
}

function describeOwner(): string {
  return JSON.stringify({ ...identifyProcess(), token: randomUUID() });
}

/** Only says yes when it is certain. The time limit covers everything else. */
function isOwnerGone(owner: string): boolean {
  try {
    const identity = JSON.parse(owner) as ProcessIdentity;
    return Number.isSafeInteger(identity.pid) && identity.pid > 0 && isProcessGone(identity);
  } catch {
    return false;
  }
}

function pause(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
