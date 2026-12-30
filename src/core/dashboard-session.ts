import { join } from 'path';
import { promises as fs } from 'fs';
import { writeFileAtomic } from './atomic-file.js';
import { ensureGlobalDir, getGlobalDir } from './global-dir.js';
import { isRecord } from './json-file.js';

export interface DashboardSessionEntry {
  url: string;
  port: number;
  pid: number;
  startedAt: string;
}

/**
 * Manages the global dashboard session
 * Stores dashboard connection info in ~/.spec-workflow-mcp/activeSession.json
 * (or SPEC_WORKFLOW_HOME if set)
 */
export class DashboardSessionManager {
  private readonly sessionPath = join(getGlobalDir(), 'activeSession.json');

  /** A missing, damaged or unreadable file means that no dashboard is known. */
  private async readSession(): Promise<DashboardSessionEntry | null> {
    try {
      const session: unknown = JSON.parse(await fs.readFile(this.sessionPath, 'utf-8'));
      return isRecord(session) && typeof session.url === 'string' && Number.isInteger(session.pid)
        ? session as unknown as DashboardSessionEntry
        : null;
    } catch {
      return null;
    }
  }

  /**
   * Check if a process is still running
   */
  private isProcessAlive(pid: number): boolean {
    try {
      // Sending signal 0 checks if process exists without actually sending a signal
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Register the dashboard session
   */
  async registerDashboard(url: string, port: number, pid: number): Promise<void> {
    const session: DashboardSessionEntry = {
      url,
      port,
      pid,
      startedAt: new Date().toISOString()
    };

    await ensureGlobalDir();
    await writeFileAtomic(this.sessionPath, JSON.stringify(session, null, 2));
  }

  /**
   * Unregister the dashboard session
   */
  async unregisterDashboard(): Promise<void> {
    await fs.rm(this.sessionPath, { force: true });
  }

  /**
   * Get the current dashboard session if it's valid
   */
  async getDashboardSession(): Promise<DashboardSessionEntry | null> {
    const session = await this.readSession();

    if (!session) {
      return null;
    }

    // Check if the dashboard process is still alive
    if (!this.isProcessAlive(session.pid)) {
      // Process is dead, clean up
      try {
        await this.unregisterDashboard();
      } catch (error) {
        // Ignore cleanup errors
      }
      return null;
    }

    return session;
  }
}
