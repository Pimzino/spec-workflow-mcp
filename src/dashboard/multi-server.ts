import dns from 'dns';
import { isIP } from 'net';
import { FastifyInstance } from 'fastify';
import open from 'open';
import { type AuthMode, checkReach } from '../core/auth-mode.js';
import { DashboardSessionManager } from '../core/dashboard-session.js';
import { getAllowedHostsFromEnv } from '../core/request-guard.js';
import { getSecurityConfig, isLocalhostAddress } from '../core/security-utils.js';
import { SecurityConfig } from '../types.js';
import { Auth } from './access.js';
import { buildApp } from './app.js';
import { JobScheduler } from './job-scheduler.js';
import { ProjectManager } from './project-manager.js';
import { realFolder } from './review-history.js';
import { describeLink, toDashboardUrl, validateAndCheckPort } from './utils.js';
import { WebSocketHub } from './websocket-hub.js';

export interface MultiDashboardOptions {
  autoOpen?: boolean;
  port?: number;
  bindAddress?: string; // Network binding address
  auth?: AuthMode; // Who has to sign in. Nobody by default
  authFixed?: boolean; // Chosen for this start, so the page cannot change it
  security?: Partial<SecurityConfig>; // Security features configuration
  noSharedWorktreeSpecs?: boolean; // Every git worktree has its own specs
  startedAtLogin?: boolean;
}

/**
 * Starts and stops the dashboard. app.ts puts the HTTP server together, routes/ answers requests
 * and WebSocketHub tells open tabs about changes.
 */
export class MultiProjectDashboardServer {
  private readonly projects: ProjectManager;
  private readonly jobs: JobScheduler;
  private readonly session = new DashboardSessionManager();
  private bindAddress: string;
  private readonly security: SecurityConfig;
  private hub?: WebSocketHub;
  private app?: FastifyInstance;
  private auth?: Auth;
  private readonly allowedHosts = getAllowedHostsFromEnv();

  constructor(private readonly options: MultiDashboardOptions = {}) {
    this.bindAddress = options.bindAddress || '127.0.0.1';
    checkReach(options.auth ?? 'off', { bindAddress: this.bindAddress, allowedHosts: this.allowedHosts });
    this.projects = new ProjectManager(options.noSharedWorktreeSpecs);
    this.jobs = new JobScheduler(this.projects);
    this.security = getSecurityConfig(options.security, options.port);
  }

  async start(): Promise<string> {
    const { port } = this.options;
    if (!port) throw new Error('Dashboard port must be specified');
    // Agents accept only localhost or an IP address from the session file
    if (this.bindAddress !== 'localhost' && !isIP(this.bindAddress)) {
      this.bindAddress = (await dns.promises.lookup(this.bindAddress)).address;
    }
    await validateAndCheckPort(port, this.bindAddress);
    this.logSecuritySettings();

    this.hub = new WebSocketHub(this.projects);
    await this.projects.initialize();
    await this.jobs.initialize();
    this.auth = await Auth.open({ mode: this.options.auth ?? 'off', fixed: this.options.authFixed ?? false }, port);
    await this.auth.history?.finishAll(async (folder, approvalId) => {
      const project = this.projects.getProjectsList().map(({ projectId }) => this.projects.getProject(projectId)!)
        .find(({ available, projectPath }) => available && realFolder(projectPath) === folder);
      return project?.approvalStorage.getApproval(approvalId);
    });
    const logins = this.auth.accounts?.company;
    if (logins?.current && logins.hasMoved(logins.current.settings)) {
      console.error(`Nobody can sign in with the company login, because ${new URL(logins.current.settings.address).hostname} is not in SPEC_WORKFLOW_ALLOWED_HOSTS. Add it, or change the company login under Settings > Login.`);
    }
    this.app = await buildApp({
      projects: this.projects, jobs: this.jobs, hub: this.hub, security: this.security, auth: this.auth, allowedHosts: this.allowedHosts,
      inContainer: !isLocalhostAddress(this.bindAddress), port, url: this.getUrl()
    });
    await this.app.listen({ port, host: this.bindAddress });

    await this.session.registerDashboard(this.getUrl(), port, process.pid, this.options.startedAtLogin);
    if (this.options.autoOpen) await open(this.getUrl());
    return this.getUrl();
  }

  async stop(): Promise<void> {
    await this.jobs.shutdown();
    await this.hub?.close();
    await this.app?.close();
    await this.projects.stop();
    this.auth?.accounts?.close();
    await this.session.unregisterDashboard().catch(() => {});
  }

  /** Lines that say how to get in, while nobody can sign in. */
  describeSetup(): string | undefined {
    const accounts = this.auth?.accounts;
    return accounts?.needsSetup() ? describeLink(accounts.createLink(), this.getUrl(), this.allowedHosts) : undefined;
  }

  getUrl(): string {
    return toDashboardUrl(this.bindAddress, this.options.port ?? 0);
  }

  private logSecuritySettings(): void {
    const { rateLimitEnabled, auditLogEnabled, corsEnabled, allowedOrigins } = this.security;
    const state = (enabled: boolean) => enabled ? 'on' : 'off';
    console.error(
      `Security: address ${this.bindAddress}, login ${this.options.auth ?? 'off'}, rate limit ${state(rateLimitEnabled)}, audit log ${state(auditLogEnabled)}, ` +
      `CORS ${state(corsEnabled)}, allowed origins ${allowedOrigins.join(', ')}`
    );
  }
}
