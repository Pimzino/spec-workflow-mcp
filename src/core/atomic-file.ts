import { randomUUID } from 'crypto';
import { promises as fs, readFileSync, readlinkSync } from 'fs';
import { hostname } from 'os';
import { hasCode } from './errors.js';

/** A lock is held for milliseconds. One this old, or dated this far ahead, belongs to a process that died. */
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
    const owner = describeOwner();
    let refusedSince: number | undefined;
    for (;;) {
      const result = await acquire(lockPath, owner);
      if (result === 'acquired') break;
      // A deleted lock file goes away soon. If it does not, this folder may not be written to at all.
      if (result === 'taken') refusedSince = undefined;
      else if (Date.now() - (refusedSince ??= Date.now()) > REFUSED_TIMEOUT_MS) throw result;
      await pause(10 + Math.random() * 30);
    }
    try {
      return await task();
    } finally {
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
  const holder = await fs.readFile(lockPath, 'utf-8').catch(() => null);
  if (holder === owner) await fs.rm(lockPath, { force: true, maxRetries: 5 });
}

async function isAbandoned(lockPath: string): Promise<boolean> {
  try {
    const owner = await fs.readFile(lockPath, 'utf-8');
    const { mtimeMs } = await fs.stat(lockPath);
    if (Math.abs(Date.now() - mtimeMs) > STALE_LOCK_MS) return true;
    // The owner may have released the lock and stopped since it was read. Then the lock is somebody else's now.
    return isOwnerGone(owner) && await fs.readFile(lockPath, 'utf-8') === owner;
  } catch {
    return false;
  }
}

function describeOwner(): string {
  return JSON.stringify({ pid: process.pid, machine: getMachine(), token: randomUUID() });
}

/** Only says yes when it is certain. The time limit covers everything else. */
function isOwnerGone(owner: string): boolean {
  try {
    const { pid, machine } = JSON.parse(owner) as { pid?: unknown; machine?: unknown };
    if (!Number.isSafeInteger(pid) || Number(pid) <= 0 || machine === null || machine !== getMachine()) return false;
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return hasCode(error, 'ESRCH');
  }
}

let machine: string | null | undefined;

/**
 * Names the place in which a process id is valid. Containers number their processes themselves and may
 * share the host name, so Linux adds the process namespace and the boot. Null when that is unknown.
 */
function getMachine(): string | null {
  if (machine !== undefined) return machine;
  try {
    const details = process.platform === 'linux'
      ? [readlinkSync('/proc/self/ns/pid'), readFileSync('/proc/sys/kernel/random/boot_id', 'utf-8').trim()]
      : [];
    machine = [hostname(), ...details].join(' ');
  } catch {
    machine = null;
  }
  return machine;
}

function pause(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
