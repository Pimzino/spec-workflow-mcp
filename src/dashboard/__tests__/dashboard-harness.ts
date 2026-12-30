import { promises as fs } from 'fs';
import net from 'net';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { vi } from 'vitest';
import { WebSocket } from 'ws';
import { SPEC_WORKFLOW_HOME_ENV } from '../../core/global-dir.js';
import { ProjectRegistry } from '../../core/project-registry.js';
import { SecurityConfig } from '../../types.js';
import { MultiProjectDashboardServer } from '../multi-server.js';

export interface Reply { status: number; body: any; headers: Headers }
export interface Message { type: string; projectId?: string; data?: any; [key: string]: any }

export async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().on('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** Lets somebody else act at the moment when the dashboard has written its temporary file. */
export function whileSaving(act: () => Promise<unknown>) {
  const writeFile = fs.writeFile;
  let done = false;
  vi.spyOn(fs, 'writeFile').mockImplementation(async (...args) => {
    await writeFile(...args);
    if (done || !String(args[0]).endsWith('.tmp') || !String(args[0]).includes('.spec-workflow')) return;
    done = true;
    await act();
  });
}

/** A running dashboard with one temporary project. The npm lookup is stubbed, everything else is real. */
export class DashboardHarness {
  readonly fetch = globalThis.fetch;
  readonly project: string;
  readonly home: string;
  port = 0;
  projectId = '';
  server!: MultiProjectDashboardServer;
  private sockets: WebSocket[] = [];
  private previousHome = process.env[SPEC_WORKFLOW_HOME_ENV];

  private constructor(readonly root: string) {
    this.project = join(root, 'project');
    this.home = join(root, 'home');
  }

  static async start(
    npm: () => Promise<unknown> = async () => ({ ok: false, json: async () => ({}) }),
    security: Partial<SecurityConfig> = {}
  ): Promise<DashboardHarness> {
    const harness = new DashboardHarness(await fs.mkdtemp(join(tmpdir(), 'specwf-dashboard-')));
    await fs.mkdir(harness.project);
    process.env[SPEC_WORKFLOW_HOME_ENV] = harness.home;
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) =>
      String(url).includes('registry.npmjs.org') ? npm() : harness.fetch(url, init)));
    harness.projectId = await new ProjectRegistry().registerProject(harness.project, process.pid);
    harness.port = await getFreePort();
    harness.server = new MultiProjectDashboardServer({ autoOpen: false, port: harness.port, security: { rateLimitEnabled: false, auditLogEnabled: false, ...security } });
    await harness.server.start();
    return harness;
  }

  get base(): string { return `/api/projects/${this.projectId}`; }

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const response = await this.fetch(`http://127.0.0.1:${this.port}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* keep text */ }
    return { status: response.status, body: parsed, headers: response.headers };
  }

  workflowPath(...parts: string[]): string { return join(this.project, '.spec-workflow', ...parts); }

  async write(path: string, content: string | Buffer): Promise<void> {
    const target = this.workflowPath(path);
    await fs.mkdir(dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }

  async writeApproval(id: string, overrides: Record<string, unknown> = {}): Promise<void> {
    const approval: Record<string, unknown> = {
      id, title: id, filePath: '.spec-workflow/specs/demo/requirements.md', type: 'document', status: 'pending',
      category: 'spec', categoryName: 'demo', createdAt: new Date().toISOString(), ...overrides
    };
    await this.write(join('approvals', String(approval.categoryName), `${id}.json`), JSON.stringify(approval));
  }

  /** Opens a WebSocket and records every message. */
  async connect(query = `?projectId=${this.projectId}`) {
    const socket = new WebSocket(`ws://127.0.0.1:${this.port}/ws${query}`);
    this.sockets.push(socket);
    const messages: Message[] = [];
    socket.on('message', data => messages.push(JSON.parse(data.toString())));
    await new Promise((resolve, reject) => { socket.on('open', resolve); socket.on('error', reject); });
    const next = (type: string, matches: (message: Message) => boolean = () => true, timeout = 8000) =>
      vi.waitFor(() => {
        const index = messages.findIndex(message => message.type === type && matches(message));
        if (index < 0) throw new Error(`No ${type} message. Got: ${messages.map(message => message.type).join(', ') || 'nothing'}`);
        return messages.splice(0, index + 1).at(-1) as Message;
      }, { timeout, interval: 25 });
    return { socket, messages, next };
  }

  async stop(): Promise<void> {
    this.sockets.forEach(socket => socket.terminate());
    await this.server.stop();
    vi.unstubAllGlobals();
    if (this.previousHome === undefined) delete process.env[SPEC_WORKFLOW_HOME_ENV];
    else process.env[SPEC_WORKFLOW_HOME_ENV] = this.previousHome;
    await fs.rm(this.root, { recursive: true, force: true });
  }
}
