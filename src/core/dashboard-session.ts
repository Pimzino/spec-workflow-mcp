import { isIP } from 'net';
import { join } from 'path';
import { promises as fs } from 'fs';
import { writeFileAtomic } from './atomic-file.js';
import { ensureGlobalDir, getGlobalDir } from './global-dir.js';
import { isRecord } from './json-file.js';
import { identifyProcess, isHere, isProcessGone, isRunning, isSameProcess, type ProcessIdentity } from './process-identity.js';

export const DASHBOARD_TEST_MESSAGE = 'MCP Workflow Dashboard Online!';

/** Says where the dashboard runs, because the global folder is often shared with a container. */
export interface DashboardSessionEntry extends ProcessIdentity {
  url: string;
  port: number;
  startedAt: string;
  startedAtLogin?: boolean;
}

export function howToStop(session: DashboardSessionEntry): string {
  if (session.startedAtLogin) return 'npx -y @pimzino/spec-workflow-mcp@latest --start-at-login off';
  return isHere(session) ? `Ctrl+C or kill ${session.pid}` : 'where it was started, such as in Docker';
}

/**
 * The session file can come from somebody else, for example when the global folder is inside a repository.
 * So accept only what a dashboard writes: http, this computer or an IP address, and nothing after the port.
 */
function parseAddress(url: unknown): string | null {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const { protocol, hostname, origin, href } = new URL(url);
  const isLocalOrIp = hostname === 'localhost' || isIP(hostname.replace(/^\[|\]$/g, '')) !== 0;
  return protocol === 'http:' && isLocalOrIp && href === `${origin}/` ? origin : null;
}

/** What a dashboard says at an address. Undefined or an error when it is not one, and an error when nobody answers in time. */
export async function askDashboard(url: string, waitMs: number): Promise<{ pid?: unknown } | undefined> {
  const response = await fetch(`${url}/api/test`, { redirect: 'error', signal: AbortSignal.timeout(waitMs) });
  const answer = await response.json() as { message?: unknown; pid?: unknown };
  return response.ok && answer.message === DASHBOARD_TEST_MESSAGE ? answer : undefined;
}

/** Whether a dashboard answers at an address, and is this process if you give one. */
export async function isDashboardAt(url: string, pid?: number): Promise<boolean> {
  const answer = await askDashboard(url, 1000).catch(() => undefined);
  return answer !== undefined && (pid === undefined || answer.pid === pid);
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
      if (!isRecord(session) || !Number.isInteger(session.pid)) return null;
      const url = parseAddress(session.url);
      return url === null ? null : { ...session as unknown as DashboardSessionEntry, url };
    } catch {
      return null;
    }
  }

  /**
   * Register the dashboard session
   */
  async registerDashboard(url: string, port: number, pid: number, startedAtLogin?: boolean): Promise<void> {
    const session: DashboardSessionEntry = {
      url,
      port,
      ...identifyProcess(pid),
      startedAt: new Date().toISOString(),
      startedAtLogin
    };

    await ensureGlobalDir();
    await writeFileAtomic(this.sessionPath, JSON.stringify(session, null, 2));
  }

  /** Forgets this dashboard. One that was started elsewhere in the meantime stays. */
  async unregisterDashboard(): Promise<void> {
    const session = await this.readSession();
    if (session && isSameProcess(session, identifyProcess())) await fs.rm(this.sessionPath, { force: true });
  }

  /** The running dashboard, or null when none can be reached, which only `isThere` can tell for one that runs elsewhere. Removes only a session that is certainly over. */
  async getDashboardSession(isThere: (url: string) => Promise<boolean> = isDashboardAt): Promise<DashboardSessionEntry | null> {
    const session = await this.readSession();
    if (!session) return null;

    if (isProcessGone(session)) {
      const current = await this.readSession();
      if (current && isSameProcess(current, session)) await fs.rm(this.sessionPath, { force: true }).catch(() => {});
      return null;
    }
    // Dashboards before 3.0 did not write where they run. A process with their id is a good sign.
    if (isHere(session) || (session.host === undefined && isRunning(session.pid))) return session;
    return await isThere(session.url) ? session : null;
  }
}
