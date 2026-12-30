import { useCallback, useEffect, useState } from 'react';
import { getJson, send } from '../../api/client';
import type { AutomationJob } from '../../types';

export type JobType = AutomationJob['type'];
export const JOB_TYPES: JobType[] = ['cleanup-approvals', 'cleanup-specs', 'cleanup-archived-specs'];

/** Named schedules. Times are those of the computer that runs the dashboard. */
export const SCHEDULES = {
  sixHours: '0 */6 * * *',
  twelveHours: '0 */12 * * *',
  daily: '0 2 * * *',
  weekly: '0 2 * * 0',
  monthly: '0 2 1 * *',
  quarterly: '0 3 1 1,4,7,10 *',
  halfYearly: '0 4 1 1,7 *',
  yearly: '0 4 1 1 *',
} as const;
export type ScheduleName = keyof typeof SCHEDULES;

export const scheduleName = (cron: string): ScheduleName | null =>
  (Object.keys(SCHEDULES) as ScheduleName[]).find((name) => SCHEDULES[name] === cron) ?? null;

interface Template {
  schedule: ScheduleName;
  daysOld: number;
}

/** Starting points for a new job. The first one is filled in. */
export const TEMPLATES: Record<JobType, Template[]> = {
  'cleanup-approvals': [
    { schedule: 'weekly', daysOld: 30 },
    { schedule: 'daily', daysOld: 7 },
    { schedule: 'monthly', daysOld: 90 },
  ],
  'cleanup-specs': [
    { schedule: 'monthly', daysOld: 120 },
    { schedule: 'weekly', daysOld: 60 },
    { schedule: 'quarterly', daysOld: 180 },
  ],
  'cleanup-archived-specs': [
    { schedule: 'halfYearly', daysOld: 365 },
    { schedule: 'monthly', daysOld: 180 },
    { schedule: 'yearly', daysOld: 730 },
  ],
};

interface Counts {
  itemsProcessed: number;
  itemsDeleted: number;
  /** Missing in runs that were recorded before specs moved to the archive. */
  itemsArchived?: number;
}

export interface JobRun extends Counts {
  executedAt: string;
  success: boolean;
  duration: number;
  error?: string;
}

export interface JobStats {
  totalExecutions: number;
  successRate: number;
  totalItemsDeleted: number;
  totalItemsArchived?: number;
}

export interface RunResult extends Counts {
  success: boolean;
  startTime: string;
  error?: string;
}

export type Outcome = 'succeeded' | 'partlyFailed' | 'failed';

/** A failed run may still have cleaned up some of the specs. */
export const outcomeOf = (run: Counts & { success: boolean }): Outcome =>
  run.success ? 'succeeded' : run.itemsDeleted + (run.itemsArchived ?? 0) > 0 ? 'partlyFailed' : 'failed';

export type JobInput = Pick<AutomationJob, 'name' | 'type' | 'enabled' | 'config' | 'schedule'>;

const url = (id: string) => `/api/jobs/${encodeURIComponent(id)}`;

/** The cleanup jobs. They belong to the dashboard, not to one project. */
export function useJobs() {
  const [jobs, setJobs] = useState<AutomationJob[]>();
  const [error, setError] = useState<string>();
  const load = useCallback(
    () =>
      getJson<AutomationJob[]>('/api/jobs').then(
        (next) => {
          setJobs(next);
          setError(undefined);
        },
        (e: Error) => setError(e.message),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const after = async <T extends { ok: boolean }>(result: T) => {
    if (result.ok) await load();
    return result;
  };
  return {
    jobs,
    error,
    load,
    create: async (job: JobInput) => after(await send('POST', '/api/jobs', { ...job, id: `job-${Date.now()}` })),
    update: async (id: string, changes: Partial<JobInput>) => after(await send('PUT', url(id), changes)),
    remove: async (id: string) => after(await send('DELETE', url(id))),
    run: async (id: string) => after(await send<RunResult>('POST', `${url(id)}/run`)),
  };
}

export function useJobHistory(id: string, lastRun?: string) {
  const [data, setData] = useState<{ runs: JobRun[]; stats: JobStats }>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    Promise.all([getJson<JobRun[]>(`${url(id)}/history?limit=20`), getJson<JobStats>(`${url(id)}/stats`)]).then(
      ([runs, stats]) => live && setData({ runs, stats }),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [id, lastRun]);
  return { data, error };
}
