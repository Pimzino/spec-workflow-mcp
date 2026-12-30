import { join } from 'path';
import { getGlobalDir } from '../core/global-dir.js';
import { isRecord, JsonFile } from '../core/json-file.js';
import { JobExecutionHistory, JobExecutionLog } from '../types.js';

const MAX_ENTRIES = 1000;

function parseHistory(raw: unknown): JobExecutionLog {
  if (raw !== undefined && !isRecord(raw)) throw new Error('expected an object with executions');
  return {
    lastUpdated: new Date().toISOString(),
    ...raw,
    executions: Array.isArray(raw?.executions) ? raw.executions.filter(isRecord) as unknown as JobExecutionHistory[] : []
  };
}

/** Past runs of cleanup jobs in job-execution-history.json, newest first. */
export class ExecutionHistoryManager {
  private readonly file = new JsonFile(join(getGlobalDir(), 'job-execution-history.json'), parseHistory);

  async recordExecution(execution: JobExecutionHistory): Promise<void> {
    await this.file.update(log => {
      log.executions.unshift(execution);
      log.executions.splice(MAX_ENTRIES);
      log.lastUpdated = new Date().toISOString();
    });
  }

  async getJobHistory(jobId: string, limit: number = 50): Promise<JobExecutionHistory[]> {
    return (await this.file.read()).executions.filter(execution => execution.jobId === jobId).slice(0, limit);
  }

  /**
   * Get execution statistics for a job
   */
  async getJobStats(jobId: string) {
    const history = await this.getJobHistory(jobId, 100);

    const successful = history.filter(e => e.success);
    const failed = history.filter(e => !e.success);

    return {
      totalExecutions: history.length,
      successfulExecutions: successful.length,
      failedExecutions: failed.length,
      successRate: history.length > 0 ? (successful.length / history.length) * 100 : 0,
      // A run that failed on one item still cleaned up the others
      totalItemsDeleted: history.reduce((sum, e) => sum + e.itemsDeleted, 0),
      totalItemsArchived: history.reduce((sum, e) => sum + (e.itemsArchived ?? 0), 0),
      avgDuration: successful.length > 0 ? successful.reduce((sum, e) => sum + e.duration, 0) / successful.length : 0,
      lastExecution: history[0] || null
    };
  }
}
