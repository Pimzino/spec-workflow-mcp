import dns from 'dns';
import { isIP } from 'net';
import { FastifyInstance } from 'fastify';
import open from 'open';
import { DashboardSessionManager } from '../core/dashboard-session.js';
import { getSecurityConfig, isLocalhostAddress } from '../core/security-utils.js';
import { SecurityConfig } from '../types.js';
import { buildApp } from './app.js';
import { JobScheduler } from './job-scheduler.js';
import { ProjectManager } from './project-manager.js';
import { toDashboardUrl, validateAndCheckPort } from './utils.js';
import { WebSocketHub } from './websocket-hub.js';

export interface MultiDashboardOptions {
  autoOpen?: boolean;
  port?: number;
  bindAddress?: string; // Network binding address
  allowExternalAccess?: boolean; // Explicit opt-in for non-localhost binding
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

  constructor(private readonly options: MultiDashboardOptions = {}) {
    this.bindAddress = options.bindAddress || '127.0.0.1';
    if (!isLocalhostAddress(this.bindAddress) && !options.allowExternalAccess) {
      throw new Error(
        `SECURITY ERROR: Binding to '${this.bindAddress}' (non-localhost) requires explicit allowExternalAccess=true. ` +
        'This exposes your dashboard to network access. Use 127.0.0.1 for localhost-only access.'
      );
    }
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
    this.app = await buildApp({ projects: this.projects, jobs: this.jobs, hub: this.hub, security: this.security, port, url: this.getUrl() });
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
    await this.session.unregisterDashboard().catch(() => {});
  }

  getUrl(): string {
    return toDashboardUrl(this.bindAddress, this.options.port ?? 0);
  }

  private logSecuritySettings(): void {
    const { rateLimitEnabled, auditLogEnabled, corsEnabled, allowedOrigins } = this.security;
    const state = (enabled: boolean) => enabled ? 'on' : 'off';
    if (!isLocalhostAddress(this.bindAddress)) {
      console.error(`WARNING: The dashboard is reachable from the network on ${this.bindAddress}. Everyone who can reach it can read and change your specs.`);
    }
    console.error(
      `Security: address ${this.bindAddress}, rate limit ${state(rateLimitEnabled)}, audit log ${state(auditLogEnabled)}, ` +
      `CORS ${state(corsEnabled)}, allowed origins ${allowedOrigins.join(', ')}`
    );
  }
}
