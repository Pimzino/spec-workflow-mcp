import assert from 'assert/strict';
import { EventEmitter } from 'events';
import { existsSync } from 'fs';
import { stat } from 'fs/promises';
import { isAbsolute, join, resolve } from 'path';
import { runExclusive } from '../core/atomic-file.js';
import { UserError } from '../core/errors.js';
import { SpecParser } from '../core/parser.js';
import { SpecWatcher } from './watcher.js';
import { ApprovalStorage } from './approval-storage.js';
import { checkNewProject } from './auth-folder.js';
import { SpecArchiveService } from '../core/archive-service.js';
import { generateProjectId, isInstanceRunning, ProjectRegistry, ProjectRegistryEntry, ProjectInstance } from '../core/project-registry.js';
import { PathUtils, validateProjectPath } from '../core/path-utils.js';
import { WorkspaceInitializer } from '../core/workspace-initializer.js';
import { resolveGitRoot, resolveGitWorkspaceRoot } from '../core/git-utils.js';
import { SteeringStatus } from '../types.js';
import { getRunningVersion } from './version.js';
import { type FSWatcher, watchFiles } from './watch-files.js';

export interface ProjectContext {
  projectId: string;
  projectPath: string;           // Translated workflow root path for specs/.spec-workflow access
  workspacePath: string;         // Translated workspace/worktree path for file artifact resolution
  originalProjectPath: string;   // Original workspace path for display/registry
  workflowRootPath: string;      // Original workflow root path for display/debugging
  projectName: string;
  available: boolean;            // False while the folder does not exist. Nothing is watched then
  watchedFolders: string;        // Which of the watched folders existed when the watch started
  instances: ProjectInstance[];  // MCP servers that run for this project
  httpAgent?: { connectedAt: number; lastCallAt: number }; // Agents that call this dashboard over HTTP
  parser: SpecParser;
  watcher: SpecWatcher;
  approvalStorage: ApprovalStorage;
  archiveService: SpecArchiveService;
}

export interface ProjectSummary {
  projectId: string;
  projectName: string;
  projectPath: string;
  available: boolean;
  instances: { pid: number; registeredAt: string }[]; // Empty when no agent is connected
}

/** How often to look for folders that went away or came back, and for agents that were killed. */
const CHECK_INTERVAL_MS = 2000;

/** Over HTTP nobody says goodbye, so an agent counts as connected for this long after its last call. */
const HTTP_AGENT_MS = 10 * 60 * 1000;

interface ProjectManagerEvents {
  'projects-update': [ProjectSummary[]];
  'project-changed': [projectId: string]; // Added, or its folder went away or came back
  'spec-change': [projectId: string];
  'task-update': [projectId: string, specName: string];
  'log-update': [projectId: string, specName: string];
  'steering-change': [projectId: string, SteeringStatus];
  'approval-change': [projectId: string];
}

export class ProjectManager extends EventEmitter<ProjectManagerEvents> {
  private registry: ProjectRegistry;
  private projects: Map<string, ProjectContext> = new Map();
  private registryWatcher?: FSWatcher;
  private checkTimer?: NodeJS.Timeout;
  private lastList = '';
  /** On macOS, all watches share one listener. It restarts for each new one, and changes in between are lost, in every project. */
  private mayHaveMissedChanges = false;
  /** Folders whose .spec-workflow was brought up to date since the start. */
  private readonly prepared = new Map<string, Promise<void>>();

  /** @param noSharedWorktreeSpecs Every git worktree has its own specs instead of those of the main checkout */
  constructor(private readonly noSharedWorktreeSpecs = false) {
    super();
    this.registry = new ProjectRegistry();
  }

  /** Loads the projects from the registry and starts watching for changes. */
  async initialize(): Promise<void> {
    await this.registry.cleanupStaleInstances();

    // Polled, because system events can be lost: the first ones after a start on macOS, and all from
    // the host in a Docker container. A missed one would hide a project until the next change.
    this.registryWatcher = await watchFiles(this.registry.getRegistryPath(), '.json', { usePolling: true, interval: 500 });
    this.registryWatcher.on('add', () => this.syncWithRegistry());
    this.registryWatcher.on('change', () => this.syncWithRegistry());
    await this.syncWithRegistry();
    this.scheduleCheck();
  }

  private scheduleCheck(): void {
    this.checkTimer = setTimeout(async () => {
      await this.checkProjects();
      if (this.checkTimer) this.scheduleCheck();
    }, CHECK_INTERVAL_MS).unref();
  }

  private checkProjects(): Promise<void> {
    return this.exclusive(async () => {
      for (const project of this.projects.values()) {
        try {
          await this.checkFolder(project);
        } catch (error) {
          console.error(`Could not check ${project.projectName}:`, error);
        }
      }
      if (this.mayHaveMissedChanges) {
        for (const { projectId, available, parser } of this.projects.values()) {
          // Also sends the specs and the reviews
          if (available) this.emit('steering-change', projectId, await parser.getProjectSteeringStatus());
        }
        this.mayHaveMissedChanges = false;
      }
      this.reportList(false);
    }).catch(error => console.error('Error checking the projects:', error));
  }

  private async checkFolder(project: ProjectContext): Promise<void> {
    const available = await isAvailable(project);
    if (available && project.available) return this.watchNewFolders(project);
    if (available === project.available) return;
    if (available) {
      await this.startWatching(project);
    } else {
      await stopWatching(project);
      console.error(`The folder of ${project.projectName} was not found: ${project.originalProjectPath}`);
    }
    project.available = available;
    this.emit('project-changed', project.projectId);
  }

  /**
   * On macOS, a watch that starts before its folder exists can stay blind for that folder, because changes
   * are lost while the watch moves there. So it starts again once the folder is there.
   */
  private async watchNewFolders(project: ProjectContext): Promise<void> {
    if (await findWatchedFolders(project) === project.watchedFolders) return;
    await stopWatching(project);
    await this.startWatching(project);
    for (const { name } of await project.parser.getAllSpecs()) this.emit('task-update', project.projectId, name);
  }

  private reportList(always = true): void {
    const list = this.getProjectsList();
    const text = JSON.stringify(list);
    if (!always && text === this.lastList) return;
    this.lastList = text;
    this.emit('projects-update', list);
  }

  /** Adding and removing takes a while. One at a time, or a project could be added twice. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    return runExclusive(`projects of ${this.registry.getRegistryPath()}`, task);
  }

  /**
   * Sync current projects with registry
   * Add new projects, remove deleted ones, update instances for existing projects
   */
  private syncWithRegistry(): Promise<void> {
    return this.exclusive(async () => {
      const entries = await this.registry.getAllProjects();
      const registered = new Set(entries.map(entry => entry.projectId));

      for (const projectId of this.projects.keys()) {
        if (!registered.has(projectId)) await this.removeProject(projectId);
      }
      for (const entry of entries) {
        const project = this.projects.get(entry.projectId);
        if (project && project.workflowRootPath === entry.workflowRootPath) {
          project.projectName = entry.projectName;
          project.instances = entry.instances;
        } else {
          // The parser and the watchers belong to one folder, so a project that moved starts again
          await this.removeProject(entry.projectId);
          await this.addProject(entry);
        }
      }
      this.reportList();
    }).catch(error => console.error('Error syncing with registry:', error));
  }

  /**
   * Add a project context
   */
  private async addProject(entry: ProjectRegistryEntry): Promise<void> {
    try {
      const context = this.createContext(entry);
      context.available = await isAvailable(context);
      if (context.available) await this.startWatching(context);
      this.projects.set(entry.projectId, context);
    } catch (error) {
      console.error(`Failed to add project ${entry.projectName}:`, error);
      return;
    }
    console.error(`Project added: ${entry.projectName} (${entry.projectId})`);
    this.emit('project-changed', entry.projectId);
  }

  private async startWatching(context: ProjectContext): Promise<void> {
    const { projectId, watcher, approvalStorage } = context;
    const folders = await findWatchedFolders(context);
    try {
      await approvalStorage.start();
      await watcher.start();
    } catch (error) {
      await stopWatching(context);
      throw error;
    }
    watcher.on('change', () => this.emit('spec-change', projectId));
    watcher.on('task-update', ({ specName }) => this.emit('task-update', projectId, specName));
    watcher.on('log-update', ({ specName }) => this.emit('log-update', projectId, specName));
    watcher.on('steering-change', ({ steeringStatus }) => this.emit('steering-change', projectId, steeringStatus));
    approvalStorage.on('approval-change', () => this.emit('approval-change', projectId));
    context.watchedFolders = folders;
    this.mayHaveMissedChanges = true;
  }

  private createContext(entry: ProjectRegistryEntry): ProjectContext {
    // Translate paths once at entry point (components should not know about Docker)
    const projectPath = PathUtils.translatePath(entry.workflowRootPath);
    const workspacePath = PathUtils.translatePath(entry.projectPath);
    const parser = new SpecParser(projectPath);
    return {
      projectId: entry.projectId,
      projectPath,
      workspacePath,
      originalProjectPath: entry.projectPath, // Keep workspace path for display/registry
      workflowRootPath: entry.workflowRootPath,
      projectName: entry.projectName,
      available: false,
      watchedFolders: '',
      instances: entry.instances,
      parser,
      watcher: new SpecWatcher(projectPath, parser),
      approvalStorage: new ApprovalStorage(projectPath, {
        originalPath: entry.workflowRootPath,
        fileResolutionPath: workspacePath
      }),
      archiveService: new SpecArchiveService(projectPath)
    };
  }

  /**
   * Remove a project context
   */
  private async removeProject(projectId: string): Promise<void> {
    const context = this.projects.get(projectId);
    if (!context) return;
    this.projects.delete(projectId);
    await stopWatching(context);
    console.error(`Project removed: ${context.projectName} (${projectId})`);
  }

  /**
   * Get a project context by ID
   */
  getProject(projectId: string): ProjectContext | undefined {
    return this.projects.get(projectId);
  }

  /**
   * Get projects list for API
   */
  getProjectsList(): ProjectSummary[] {
    return Array.from(this.projects.values(), project => ({
      projectId: project.projectId,
      projectName: project.projectName,
      projectPath: project.originalProjectPath,  // Return original path for display
      available: project.available,
      instances: [
        ...project.instances.filter(isInstanceRunning).map(({ pid, registeredAt }) => ({ pid, registeredAt })),
        // For agents over HTTP, this process is the MCP server
        ...(isHttpAgentConnected(project) ? [{ pid: process.pid, registeredAt: new Date(project.httpAgent.connectedAt).toISOString() }] : [])
      ]
    }));
  }

  /** Compares text only, so it says nothing about folders that are not in the list. */
  isListed(projectPath: string): boolean {
    const wanted = resolve(PathUtils.translatePath(projectPath));
    return [...this.projects.values()].some(({ workspacePath }) => resolve(workspacePath) === wanted);
  }

  private findFolders(projectPath: string): { workspacePath: string; workflowRootPath: string } {
    const workspacePath = PathUtils.resolveProjectPath(resolveGitWorkspaceRoot(projectPath));
    return { workspacePath, workflowRootPath: this.noSharedWorktreeSpecs ? workspacePath : PathUtils.resolveProjectPath(resolveGitRoot(workspacePath)) };
  }

  /**
   * The project of a call over HTTP. The first call of a project adds it to the list.
   * Everything is checked before anything is written.
   */
  async openForAgent(projectPath: string): Promise<ProjectContext> {
    if (!isAbsolute(PathUtils.translatePath(projectPath))) {
      throw new UserError(`projectPath must be an absolute path, but this is not one: "${projectPath}"`);
    }
    await validateProjectPath(PathUtils.translatePath(projectPath));
    const { workspacePath, workflowRootPath } = this.findFolders(projectPath);
    checkNewProject(workspacePath, workflowRootPath);
    const root = await validateProjectPath(PathUtils.translatePath(workflowRootPath));

    const prepare = () => {
      const done = new WorkspaceInitializer(root, getRunningVersion()).initializeWorkspace();
      this.prepared.set(root, done);
      return done;
    };
    await (this.prepared.get(root) ?? prepare());
    // The dashboard runs for days, so someone may have deleted the folder since
    if (!existsSync(join(PathUtils.getWorkflowRoot(root), 'templates'))) await prepare();

    const projectId = generateProjectId(workspacePath);
    if (this.projects.get(projectId)?.workflowRootPath !== workflowRootPath) {
      await this.registry.addProject(workspacePath, { workflowRootPath });
      await this.syncWithRegistry();
    }
    const project = this.projects.get(projectId);
    assert(project, `Could not open ${workspacePath}. The log of the dashboard has the reason.`);

    const now = Date.now();
    project.httpAgent = { connectedAt: isHttpAgentConnected(project) ? project.httpAgent.connectedAt : now, lastCallAt: now };
    return project;
  }

  /**
   * Manually add a project by path
   */
  async addProjectByPath(projectPath: string): Promise<string> {
    const stats = await stat(PathUtils.translatePath(projectPath)).catch(() => null);
    if (!stats?.isDirectory()) throw new UserError(`Folder not found: ${projectPath}`);

    const { workspacePath, workflowRootPath } = this.findFolders(projectPath);
    checkNewProject(workspacePath, workflowRootPath);

    return this.exclusive(async () => {
      let entry = await this.registry.getProject(workspacePath);
      if (!entry) {
        const projectId = await this.registry.addProject(workspacePath, { workflowRootPath });
        entry = await this.registry.getProjectById(projectId);
      }
      if (!entry) throw new Error(`Project was not registered: ${workspacePath}`);
      if (!this.projects.has(entry.projectId)) await this.addProject(entry);
      this.reportList();
      return entry.projectId;
    });
  }

  /**
   * Take a project off the list. Its files stay.
   */
  async removeProjectById(projectId: string): Promise<void> {
    await this.exclusive(async () => {
      await this.registry.unregisterProjectById(projectId);
      await this.removeProject(projectId);
      this.reportList();
    });
  }

  /**
   * Stop the project manager
   */
  async stop(): Promise<void> {
    clearTimeout(this.checkTimer);
    this.checkTimer = undefined;
    await this.registryWatcher?.close();
    this.registryWatcher = undefined;
    await this.exclusive(() => Promise.all([...this.projects.keys()].map(projectId => this.removeProject(projectId))));

    // Remove all listeners
    this.removeAllListeners();
  }
}

function isHttpAgentConnected(project: ProjectContext): project is ProjectContext & { httpAgent: object } {
  return project.httpAgent !== undefined && Date.now() - project.httpAgent.lastCallAt < HTTP_AGENT_MS;
}

async function stopWatching({ watcher, approvalStorage }: ProjectContext): Promise<void> {
  await Promise.allSettled([watcher.stop(), approvalStorage.stop()]);
}

const areFolders = (paths: string[]) => Promise.all(paths.map(path => stat(path).then(stats => stats.isDirectory(), () => false)));

/** A worktree needs its own folder and the one with the specs. */
async function isAvailable({ workspacePath, projectPath }: ProjectContext): Promise<boolean> {
  return (await areFolders([workspacePath, projectPath])).every(Boolean);
}

/** Such as "true,false,true". */
async function findWatchedFolders({ projectPath }: ProjectContext): Promise<string> {
  return (await areFolders([PathUtils.getApprovalsPath(projectPath), PathUtils.getSpecPath(projectPath, ''), PathUtils.getSteeringPath(projectPath)])).join();
}
