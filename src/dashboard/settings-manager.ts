import { join } from 'path';
import type { AuthMode } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
import { getGlobalDir } from '../core/global-dir.js';
import { isRecord, JsonFile } from '../core/json-file.js';
import { AutomationJob, GlobalSettings } from '../types.js';

function parseSettings(raw: unknown): GlobalSettings {
  if (raw !== undefined && !isRecord(raw)) throw new Error('expected an object with settings');
  const now = new Date().toISOString();
  return {
    createdAt: now,
    lastModified: now,
    ...raw,
    automationJobs: Array.isArray(raw?.automationJobs) ? raw.automationJobs.filter(isRecord) as unknown as AutomationJob[] : []
  };
}

/** The dashboard settings in settings.json. */
export class SettingsManager {
  private readonly file = new JsonFile(join(getGlobalDir(), 'settings.json'), parseSettings);

  /** Who has to sign in. auth-choice.ts reads it. */
  setAuth(mode: AuthMode): Promise<void> {
    return this.file.update(settings => {
      settings.auth = mode;
      settings.lastModified = new Date().toISOString();
    });
  }

  async getAllJobs(): Promise<AutomationJob[]> {
    return (await this.file.read()).automationJobs;
  }

  async getJob(jobId: string): Promise<AutomationJob | null> {
    return (await this.getAllJobs()).find(job => job.id === jobId) ?? null;
  }

  async addJob(job: AutomationJob): Promise<void> {
    await this.change(jobs => {
      if (jobs.some(existing => existing.id === job.id)) throw new UserError(`Job with ID ${job.id} already exists`);
      jobs.push(job);
    });
  }

  /** The id and the type of a job never change. */
  async updateJob(jobId: string, updates: Partial<AutomationJob>): Promise<void> {
    await this.change(jobs => {
      const job = jobs.find(existing => existing.id === jobId);
      if (!job) throw new UserError(`Job with ID ${jobId} not found`);
      Object.assign(job, updates, { id: job.id, type: job.type });
    });
  }

  async deleteJob(jobId: string): Promise<void> {
    await this.change(jobs => {
      const index = jobs.findIndex(existing => existing.id === jobId);
      if (index === -1) throw new UserError(`Job with ID ${jobId} not found`);
      jobs.splice(index, 1);
    });
  }

  private change(apply: (jobs: AutomationJob[]) => void): Promise<void> {
    return this.file.update(settings => {
      apply(settings.automationJobs);
      settings.lastModified = new Date().toISOString();
    });
  }
}
