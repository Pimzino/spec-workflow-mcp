import { promises as fs } from 'fs';
import { join } from 'path';
import * as cron from 'node-cron';
import { hasCode, UserError } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';
import { AutomationJob } from '../types.js';
import { ExecutionHistoryManager } from './execution-history-manager.js';
import { ProjectContext, ProjectManager } from './project-manager.js';
import { SettingsManager } from './settings-manager.js';

export interface JobExecutionResult {
  jobId: string;
  jobName: string;
  success: boolean;
  startTime: string;
  endTime: string;
  duration: number; // in milliseconds
  itemsProcessed: number;
  itemsDeleted: number;
  error?: string;
}

const JOB_TYPES: readonly AutomationJob['type'][] = ['cleanup-approvals', 'cleanup-specs', 'cleanup-archived-specs'];
const MAX_DAYS_OLD = 3650;

/** These jobs delete files, so bad input must never reach them. */
export function validateJob(job: Pick<AutomationJob, 'id' | 'name' | 'type' | 'enabled' | 'config' | 'schedule'>): void {
  if (typeof job.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(job.id)) throw new UserError('Invalid job id');
  if (typeof job.name !== 'string' || !job.name.trim() || job.name.length > 200) throw new UserError('Invalid job name');
  if (!JOB_TYPES.includes(job.type)) throw new UserError('Invalid job type');
  if (typeof job.enabled !== 'boolean') throw new UserError('enabled must be true or false');
  const daysOld = job.config?.daysOld;
  if (!Number.isInteger(daysOld) || daysOld < 1 || daysOld > MAX_DAYS_OLD) {
    throw new UserError(`daysOld must be a whole number between 1 and ${MAX_DAYS_OLD}`);
  }
  if (typeof job.schedule !== 'string' || !cron.validate(job.schedule)) throw new UserError('Invalid cron schedule');
}

interface CleanupResult {
  processed: number;
  deleted: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class JobScheduler {
  private settingsManager: SettingsManager;
  private historyManager: ExecutionHistoryManager;
  private projectManager: ProjectManager;
  private scheduledJobs: Map<string, cron.ScheduledTask> = new Map();

  constructor(projectManager: ProjectManager) {
    this.settingsManager = new SettingsManager();
    this.historyManager = new ExecutionHistoryManager();
    this.projectManager = projectManager;
  }

  /**
   * Initialize the scheduler
   * 1. Run catch-up for any missed jobs
   * 2. Schedule recurring jobs
   */
  async initialize(): Promise<void> {
    try {
      const jobs = await this.settingsManager.getAllJobs();

      // Run catch-up for all enabled jobs
      for (const job of jobs) {
        if (job.enabled) {
          await this.runJob(job);
        }
      }

      // Schedule recurring jobs
      for (const job of jobs) {
        if (job.enabled) {
          this.scheduleJob(job);
        }
      }

      console.error('[JobScheduler] Initialized with ' + jobs.length + ' jobs');
    } catch (error) {
      console.error('[JobScheduler] Failed to initialize:', error);
    }
  }

  /** Runs a job and records the result, however it was started */
  private async runJob(job: AutomationJob): Promise<JobExecutionResult> {
    const result = await this.executeJob(job);
    console.error(`[JobScheduler] "${job.name}": ${result.itemsDeleted} items deleted in ${result.duration}ms`);
    try {
      await this.historyManager.recordExecution({
        jobId: job.id,
        jobName: job.name,
        jobType: job.type,
        executedAt: result.startTime,
        success: result.success,
        duration: result.duration,
        itemsProcessed: result.itemsProcessed,
        itemsDeleted: result.itemsDeleted,
        error: result.error
      });
      await this.settingsManager.updateJob(job.id, { lastRun: result.startTime });
    } catch (error) {
      console.error(`[JobScheduler] Could not record the run of "${job.name}":`, error);
    }
    return result;
  }

  /**
   * Schedule a recurring job with cron
   */
  private scheduleJob(job: AutomationJob): void {
    this.unscheduleJob(job.id);
    try {
      this.scheduledJobs.set(job.id, cron.schedule(job.schedule, () => this.runJob(job)));
      console.error(`[JobScheduler] Scheduled job "${job.name}" with cron: ${job.schedule}`);
    } catch (error) {
      console.error(`[JobScheduler] Failed to schedule job "${job.name}":`, error);
    }
  }

  private unscheduleJob(jobId: string): void {
    this.scheduledJobs.get(jobId)?.destroy();
    this.scheduledJobs.delete(jobId);
  }

  /**
   * Execute a job against all projects
   */
  private async executeJob(job: AutomationJob): Promise<JobExecutionResult> {
    const startTime = new Date();
    let itemsProcessed = 0;
    let itemsDeleted = 0;
    let error: string | undefined;

    try {
      // Settings may have been saved by an older version or edited by hand
      validateJob(job);
      const projects = this.projectManager.getProjectsList();

      for (const project of projects) {
        const projectContext = this.projectManager.getProject(project.projectId);
        if (!projectContext) continue;

        const { processed, deleted } = await this.cleanUp(job.type, projectContext, Date.now() - job.config.daysOld * DAY_MS);
        itemsProcessed += processed;
        itemsDeleted += deleted;
      }
    } catch (e) {
      console.error(`[JobScheduler] "${job.name}" failed:`, e);
      error = e instanceof UserError ? e.message : 'The cleanup failed. The dashboard log has the details.';
    }

    const endTime = new Date();

    return {
      jobId: job.id,
      jobName: job.name,
      success: !error,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      duration: endTime.getTime() - startTime.getTime(),
      itemsProcessed,
      itemsDeleted,
      error
    };
  }

  private cleanUp(type: AutomationJob['type'], project: ProjectContext, cutoff: number): Promise<CleanupResult> {
    switch (type) {
      case 'cleanup-approvals': return this.cleanUpApprovals(project, cutoff);
      case 'cleanup-specs': return this.cleanUpSpecs(project, cutoff);
      case 'cleanup-archived-specs': return this.cleanUpArchivedSpecs(project, cutoff);
    }
  }

  /** Counts from the decision, so that an agent still finds the answer to an old request. */
  private async cleanUpApprovals({ approvalStorage }: ProjectContext, cutoff: number): Promise<CleanupResult> {
    const approvals = await approvalStorage.getAllApprovals();
    let deleted = 0;
    for (const { id, status, createdAt, respondedAt } of approvals) {
      if (status === 'pending' || !(Date.parse(respondedAt ?? createdAt) < cutoff)) continue;
      if (await approvalStorage.deleteApproval(id)) deleted++;
    }
    return { processed: approvals.length, deleted };
  }

  private async cleanUpSpecs({ parser, projectPath, approvalStorage }: ProjectContext, cutoff: number): Promise<CleanupResult> {
    const names = (await parser.getAllSpecs()).map(spec => spec.name);
    if (names.length === 0) return { processed: 0, deleted: 0 };
    const waiting = new Set((await approvalStorage.getAllPendingApprovals()).map(approval => approval.categoryName));
    const deleted = await this.deleteOldFolders(
      projectPath,
      PathUtils.getSpecPath(projectPath, ''),
      PathUtils.getApprovalsPath(projectPath),
      names.filter(name => !waiting.has(name)),
      cutoff
    );
    return { processed: names.length, deleted };
  }

  private async cleanUpArchivedSpecs({ parser, projectPath }: ProjectContext, cutoff: number): Promise<CleanupResult> {
    const names = (await parser.getAllArchivedSpecs()).map(spec => spec.name);
    if (names.length === 0) return { processed: 0, deleted: 0 };
    const deleted = await this.deleteOldFolders(
      projectPath,
      PathUtils.getArchiveSpecsPath(projectPath),
      PathUtils.getArchiveApprovalPath(projectPath, ''),
      names,
      cutoff
    );
    return { processed: names.length, deleted };
  }

  /** Deletes spec folders in which nothing changed since the cutoff, and the approvals that belong to them. */
  private async deleteOldFolders(projectPath: string, specsPath: string, approvalsPath: string, names: string[], cutoff: number): Promise<number> {
    const bases = PathUtils.getProjectBases(projectPath);
    const specsDir = await PathUtils.resolveRealPathWithinBases(specsPath, bases);
    const approvalsDir = await PathUtils.resolveRealPathWithinBases(approvalsPath, bases).catch(error => {
      if (hasCode(error, 'ENOENT')) return null;
      throw error;
    });
    let deleted = 0;
    for (const name of names) {
      try {
        if (await getLastModified(join(specsDir, name)) >= cutoff) continue;
        await fs.rm(join(specsDir, name), { recursive: true, force: true });
        if (approvalsDir) await fs.rm(join(approvalsDir, name), { recursive: true, force: true });
        deleted++;
      } catch (error) {
        console.error(`Failed to delete ${name}:`, error);
      }
    }
    return deleted;
  }

  /**
   * Manually trigger a job execution
   */
  async runJobManually(jobId: string): Promise<JobExecutionResult> {
    const job = await this.settingsManager.getJob(jobId);
    if (!job) {
      throw new UserError(`Job with ID ${jobId} not found`);
    }

    return this.runJob(job);
  }

  /**
   * Update a job configuration and reschedule if needed
   */
  async updateJob(jobId: string, updates: Partial<AutomationJob>): Promise<void> {
    const current = await this.settingsManager.getJob(jobId);
    if (!current) {
      throw new UserError(`Job with ID ${jobId} not found`);
    }
    const { name = current.name, enabled = current.enabled, config = current.config, schedule = current.schedule } = updates ?? {};
    const changes = { name, enabled, config: { daysOld: config?.daysOld }, schedule };
    // A job saved with bad values never runs, but it must still be possible to switch it off
    const onlyDisables = updates?.enabled === false && Object.keys(updates).length === 1;
    if (!onlyDisables) validateJob({ ...current, ...changes });

    // Update in settings
    await this.settingsManager.updateJob(jobId, changes);

    // Reschedule if enabled status or schedule changed
    const job = await this.settingsManager.getJob(jobId);
    if (job) {
      if (job.enabled) {
        this.scheduleJob(job);
      } else {
        this.unscheduleJob(job.id);
      }
    }
  }

  /**
   * Delete a job
   */
  async deleteJob(jobId: string): Promise<void> {
    this.unscheduleJob(jobId);
    // Delete from settings
    await this.settingsManager.deleteJob(jobId);
  }

  /**
   * Add a new job
   */
  async addJob(job: AutomationJob): Promise<void> {
    validateJob(job);
    await this.settingsManager.addJob(job);

    // Schedule if enabled
    if (job.enabled) {
      this.scheduleJob(job);
    }
  }

  /**
   * Get all jobs
   */
  async getAllJobs(): Promise<AutomationJob[]> {
    return await this.settingsManager.getAllJobs();
  }

  getJob(jobId: string): Promise<AutomationJob | null> {
    return this.settingsManager.getJob(jobId);
  }

  /**
   * Get execution history for a job
   */
  async getJobExecutionHistory(jobId: string, limit: number = 50) {
    return await this.historyManager.getJobHistory(jobId, limit);
  }

  /**
   * Get execution statistics for a job
   */
  async getJobStats(jobId: string) {
    return await this.historyManager.getJobStats(jobId);
  }

  /**
   * Shutdown the scheduler
   */
  async shutdown(): Promise<void> {
    for (const jobId of [...this.scheduledJobs.keys()]) this.unscheduleJob(jobId);
    console.error('[JobScheduler] Shutdown complete');
  }
}

/** The newest change of anything in a folder. Creation times are missing on some file systems and new after a checkout. */
async function getLastModified(dir: string): Promise<number> {
  const entries = await fs.readdir(dir, { recursive: true });
  const stats = await Promise.all([dir, ...entries.map(entry => join(dir, entry))].map(path => fs.lstat(path)));
  return Math.max(...stats.map(({ mtimeMs }) => mtimeMs));
}
