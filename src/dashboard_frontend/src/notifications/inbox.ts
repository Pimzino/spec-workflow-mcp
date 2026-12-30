import { readStored, writeStored } from '../lib/useStoredState';

export interface InboxItem {
  /** Names the event, not the moment. The same event never notifies twice, not even after a reload. */
  key: string;
  projectId: string;
  text: 'review' | 'taskStarted' | 'taskDone' | 'tasksDone' | 'specDone';
  params: Record<string, string | number>;
  href: string;
  at: string;
  read: boolean;
}

const INBOX = 'swm:inbox';
const SEEN = 'swm:seen';

export const readInbox = () => readStored<InboxItem[]>(INBOX, []);
export const writeInbox = (items: InboxItem[]) => writeStored(INBOX, items);

/** Returns the events that were never seen before and records them. */
export function takeNew(items: InboxItem[]): InboxItem[] {
  const seen = readStored<string[]>(SEEN, []);
  const fresh = items.filter((item) => !seen.includes(item.key));
  if (fresh.length) writeStored(SEEN, [...seen, ...fresh.map((i) => i.key)].slice(-1000));
  return fresh;
}

interface TaskSnapshot {
  completed: number;
  total: number;
  inProgress: string | null;
}

interface TaskInput {
  projectId: string;
  spec: string;
  specTitle: string;
  before: TaskSnapshot;
  after: TaskSnapshot & { taskTitle?: string };
  now: string;
}

/** What changed between two task lists, as inbox items. */
export function taskEvents({ projectId, spec, specTitle, before, after, now }: TaskInput): InboxItem[] {
  const base = { projectId, at: now, read: false, href: `/tasks?spec=${encodeURIComponent(spec)}` };
  const key = (event: string) => `${projectId}:${spec}:${event}`;
  const done = after.completed - before.completed;
  const params = { spec: specTitle, completed: after.completed, total: after.total };

  if (done > 0 && after.total > 0 && after.completed === after.total) {
    return [{ ...base, key: key(`all:${after.total}`), text: 'specDone', params }];
  }
  const events: InboxItem[] = [];
  if (done > 0) {
    const text = done === 1 ? 'taskDone' : 'tasksDone';
    events.push({ ...base, key: key(`done:${after.completed}/${after.total}`), text, params: { ...params, count: done } });
  }
  if (after.inProgress && after.inProgress !== before.inProgress) {
    const task = after.taskTitle ?? after.inProgress;
    events.push({ ...base, key: key(`started:${after.inProgress}`), text: 'taskStarted', params: { spec: specTitle, task } });
  }
  return events;
}
