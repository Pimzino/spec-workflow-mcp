import { readFileSync, readlinkSync } from 'fs';
import { hostname } from 'os';
import { hasCode } from './errors.js';

/** Which process, and where its id is valid. Several machines and containers can share the global folder. */
export interface ProcessIdentity {
  pid: number;
  host?: string;
  boot?: string; // Linux only
  namespace?: string; // Linux only. Containers number their processes themselves and may share the host name
}

let place: Omit<ProcessIdentity, 'pid'> | undefined;

function getPlace(): Omit<ProcessIdentity, 'pid'> {
  if (place) return place;
  if (process.platform !== 'linux') return (place = { host: hostname() });
  const read = (get: () => string) => { try { return get().trim(); } catch { return 'unknown'; } };
  return (place = {
    host: hostname(),
    boot: read(() => readFileSync('/proc/sys/kernel/random/boot_id', 'utf-8')),
    namespace: read(() => readlinkSync('/proc/self/ns/pid'))
  });
}

export function identifyProcess(pid: number = process.pid): ProcessIdentity {
  return { pid, ...getPlace() };
}

/** Whether the process id of another process means the same here. */
export function isHere({ host, boot, namespace }: ProcessIdentity): boolean {
  const here = getPlace();
  return host === here.host && boot === here.boot && namespace === here.namespace && boot !== 'unknown' && namespace !== 'unknown';
}

/** True only when this machine can tell. A process somewhere else may well be running. */
export function isProcessGone(identity: ProcessIdentity): boolean {
  return isHere(identity) && !isRunning(identity.pid);
}

/** Whether a process id is in use on this machine. */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !hasCode(error, 'ESRCH');
  }
}

/** Whether both ran under the same name, but this machine has started again since. */
export function isFromEarlierBoot({ host, boot }: ProcessIdentity): boolean {
  const here = getPlace();
  const known = [boot, here.boot].every(value => value !== undefined && value !== 'unknown');
  return host === here.host && known && boot !== here.boot;
}

export function isSameProcess(a: ProcessIdentity, b: ProcessIdentity): boolean {
  return a.pid === b.pid && a.host === b.host && a.boot === b.boot && a.namespace === b.namespace;
}
