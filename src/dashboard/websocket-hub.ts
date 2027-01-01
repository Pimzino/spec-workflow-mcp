import { WebSocket } from 'ws';
import { ImplementationLogManager } from './implementation-log-manager.js';
import type { ProjectManager } from './project-manager.js';
import { readTasks } from './tasks.js';
import { PathUtils } from '../core/path-utils.js';
import { hasCode } from '../core/errors.js';

const HEARTBEAT_MS = 30_000;
const SPEC_DEBOUNCE_MS = 300;
const CLOSE_TIMEOUT_MS = 500;
/** "Service restart". Browsers that see it connect again, unlike after a normal close. */
const CLOSE_CODE = 1012;

export interface DashboardMessage {
  type: string;
  projectId?: string;
  data?: unknown;
  [key: string]: unknown;
}

interface Client {
  socket: WebSocket;
  projectId?: string;
  isAlive: boolean;
  /** Whether the person is still signed in, with the same role. */
  mayStay: () => Promise<boolean>;
}

/** The page then asks who is signed in, and with which role. */
const SIGNED_OUT_CODE = 4401;

/** Knows every open dashboard tab and tells it what changed in its project. */
export class WebSocketHub {
  private readonly clients = new Set<Client>();
  private readonly pendingSpecUpdates = new Map<string, NodeJS.Timeout>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor(private readonly projects: ProjectManager) {
    this.heartbeat = setInterval(() => this.checkConnections(), HEARTBEAT_MS).unref();
    projects.on('projects-update', list => this.sendToAll({ type: 'projects-update', data: { projects: list } }));
    projects.on('project-changed', projectId => this.sendInitialStateToAll(projectId));
    projects.on('spec-change', projectId => this.documentsChanged(projectId));
    projects.on('task-update', (projectId, specName) => this.tasksChanged(projectId, specName));
    projects.on('log-update', (projectId, specName) => this.logsChanged(projectId, specName));
    projects.on('steering-change', (projectId, status) => {
      this.sendToProject(projectId, { type: 'steering-update', data: status });
      this.documentsChanged(projectId);
    });
    projects.on('approval-change', projectId => this.approvalsChanged(projectId));
  }

  connect(socket: WebSocket, projectId: string | undefined, mayStay: Client['mayStay']): void {
    const client: Client = { socket, projectId, isAlive: true, mayStay };
    this.clients.add(client);
    socket.on('pong', () => { client.isAlive = true; });
    socket.on('close', () => this.clients.delete(client));
    socket.on('error', () => this.clients.delete(client));
    socket.on('message', data => {
      const requested = parseSubscription(data.toString());
      if (!requested) return;
      client.projectId = requested;
      void this.sendInitialState(client);
    });

    this.send(client, { type: 'projects-update', data: { projects: this.projects.getProjectsList() } });
    void this.sendInitialState(client);
  }

  sendToProject(projectId: string, message: DashboardMessage): void {
    for (const client of this.clients) {
      if (client.projectId === projectId) this.send(client, { ...message, projectId });
    }
  }

  /** Several files often change together, so this waits until things are quiet. Reviews carry the version of their document. */
  private documentsChanged(projectId: string): void {
    clearTimeout(this.pendingSpecUpdates.get(projectId));
    this.pendingSpecUpdates.set(projectId, setTimeout(() => {
      this.pendingSpecUpdates.delete(projectId);
      void this.report('spec-update', projectId, async ({ parser }) => ({
        specs: await parser.getAllSpecs(),
        archivedSpecs: await parser.getAllArchivedSpecs()
      }));
      this.sendApprovals(projectId);
    }, SPEC_DEBOUNCE_MS));
  }

  approvalsChanged(projectId: string): void {
    this.sendApprovals(projectId);
    // The status of a document depends on its approvals
    this.documentsChanged(projectId);
  }

  private sendApprovals(projectId: string): void {
    void this.report('approval-update', projectId, ({ approvalStorage }) => approvalStorage.getAllPendingApprovals());
  }

  tasksChanged(projectId: string, specName: string): void {
    void this.report('task-status-update', projectId, async project => {
      const { tasks, summary, inProgressTask } = (await readTasks(project, specName)).parsed;
      return { specName, taskList: tasks, summary, inProgress: inProgressTask };
    });
  }

  logsChanged(projectId: string, specName: string): void {
    void this.report('implementation-log-update', projectId, async ({ projectPath }) => ({
      specName,
      entries: await new ImplementationLogManager(PathUtils.getSpecPath(projectPath, specName), { skipUnreadable: true }).getAllLogs()
    }));
  }

  /** Browsers get a moment to say goodbye. A tab that is asleep does not hold up the shutdown. */
  async close(): Promise<void> {
    clearInterval(this.heartbeat);
    for (const timer of this.pendingSpecUpdates.values()) clearTimeout(timer);
    this.pendingSpecUpdates.clear();
    await Promise.all([...this.clients].map(({ socket }) => new Promise<void>(resolve => {
      const timer = setTimeout(() => socket.terminate(), CLOSE_TIMEOUT_MS);
      socket.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.close(CLOSE_CODE);
    })));
  }

  private async report(
    type: string,
    projectId: string,
    load: (project: NonNullable<ReturnType<ProjectManager['getProject']>>) => Promise<unknown>
  ): Promise<void> {
    const project = this.projects.getProject(projectId);
    if (!project || ![...this.clients].some(client => client.projectId === projectId)) return;
    try {
      this.sendToProject(projectId, { type, data: await load(project) });
    } catch (error) {
      // The spec was moved or deleted in the meantime
      if (!hasCode(error, 'ENOENT')) console.error(`Could not send ${type}:`, error);
    }
  }

  private sendInitialStateToAll(projectId: string): void {
    for (const client of this.clients) {
      if (client.projectId === projectId) void this.sendInitialState(client);
    }
  }

  private async sendInitialState(client: Client): Promise<void> {
    const { projectId } = client;
    const project = projectId && this.projects.getProject(projectId);
    if (!project) return;
    try {
      const [specs, archivedSpecs, approvals] = await Promise.all([
        project.parser.getAllSpecs(),
        project.parser.getAllArchivedSpecs(),
        project.approvalStorage.getAllPendingApprovals()
      ]);
      this.send(client, { type: 'initial', projectId, data: { specs, archivedSpecs, approvals } });
    } catch (error) {
      console.error('Could not send the state of a project:', error);
    }
  }

  private sendToAll(message: DashboardMessage): void {
    for (const client of this.clients) this.send(client, message);
  }

  private send({ socket }: Client, message: DashboardMessage): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  /** Closes the connections of people who signed out, were removed or have another role now. */
  async checkAccess(): Promise<void> {
    await Promise.all([...this.clients].map(async ({ socket, mayStay }) => {
      const stays = await mayStay().catch(error => console.error('Could not check a session:', error));
      if (!stays) socket.close(SIGNED_OUT_CODE);
    }));
  }

  private checkConnections(): void {
    void this.checkAccess();
    for (const client of this.clients) {
      if (!client.isAlive) {
        client.socket.terminate();
        continue;
      }
      client.isAlive = false;
      if (client.socket.readyState === WebSocket.OPEN) client.socket.ping();
    }
  }
}

function parseSubscription(text: string): string | null {
  try {
    const message = JSON.parse(text) as { type?: unknown; projectId?: unknown } | null;
    return message?.type === 'subscribe' && typeof message.projectId === 'string' ? message.projectId : null;
  } catch {
    return null;
  }
}
