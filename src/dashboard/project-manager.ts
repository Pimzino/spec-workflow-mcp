import { EventEmitter } from 'events';
import { stat } from 'fs/promises';
import { runExclusive } from '../core/atomic-file.js';
import { UserError } from '../core/errors.js';
import { SpecParser } from '../core/parser.js';
import { SpecWatcher } from './watcher.js';
import { ApprovalStorage } from './approval-storage.js';
import { SpecArchiveService } from '../core/archive-service.js';
import { ProjectRegistry, ProjectRegistryEntry, ProjectInstance } from '../core/project-registry.js';
import { PathUtils } from '../core/path-utils.js';
import { resolveGitRoot, resolveGitWorkspaceRoot } from '../core/git-utils.js';
import { SteeringStatus } from '../types.js';
import { type FSWatcher, watchFiles } from './watch-files.js';

export interface ProjectContext {
  projectId: string;
  projectPath: string;           // Translated workflow root path for specs/.spec-workflow access
  workspacePath: string;         // Translated workspace/worktree path for file artifact resolution
  originalProjectPath: string;   // Original workspace path for display/registry
  workflowRootPath: string;      // Original workflow root path for display/debugging
  projectName: string;
  instances: ProjectInstance[];  // Active MCP server instances for this project
  parser: SpecParser;
  watcher: SpecWatcher;
  approvalStorage: ApprovalStorage;
  archiveService: SpecArchiveService;
}

export type ProjectSummary = Pick<ProjectContext, 'projectId' | 'projectName' | 'projectPath' | 'instances'>;

interface ProjectManagerEvents {
  'projects-update': [ProjectSummary[]];
  'project-added': [projectId: string];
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

  constructor() {
    super();
    this.registry = new ProjectRegistry();
  }

  /**
   * Initialize the project manager
   * Loads projects from registry and starts watching for changes
   * Note: MCP servers handle their own lifecycle cleanup via stop()
   */
  async initialize(): Promise<void> {
    // Clean up stale instances once at startup (self-healing for crashes)
    await this.registry.cleanupStaleProjects();

    // Polled, because system events can be lost: the first ones after a start on macOS, and all from
    // the host in a Docker container. A missed one would hide a project until the next change.
    this.registryWatcher = await watchFiles(this.registry.getRegistryPath(), '.json', { usePolling: true, interval: 500 });
    this.registryWatcher.on('add', () => this.syncWithRegistry());
    this.registryWatcher.on('change', () => this.syncWithRegistry());
    await this.syncWithRegistry();

    // Note: Removed periodic cleanup interval
    // MCP servers are responsible for cleaning up their own instances on stop()
    // The cleanup at startup handles any orphaned instances from crashes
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
      this.emit('projects-update', this.getProjectsList());
    }).catch(error => console.error('Error syncing with registry:', error));
  }

  /**
   * Add a project context
   */
  private async addProject(entry: ProjectRegistryEntry): Promise<void> {
    const { projectId } = entry;
    let context: ProjectContext;
    try {
      context = this.createContext(entry);
      try {
        await context.approvalStorage.start();
        await context.watcher.start();
      } catch (error) {
        await stopWatching(context);
        throw error;
      }
    } catch (error) {
      console.error(`Failed to add project ${entry.projectName}:`, error);
      return;
    }

    const { watcher, approvalStorage } = context;
    watcher.on('change', () => this.emit('spec-change', projectId));
    watcher.on('task-update', ({ specName }) => this.emit('task-update', projectId, specName));
    watcher.on('log-update', ({ specName }) => this.emit('log-update', projectId, specName));
    watcher.on('steering-change', ({ steeringStatus }) => this.emit('steering-change', projectId, steeringStatus));
    approvalStorage.on('approval-change', () => this.emit('approval-change', projectId));

    this.projects.set(projectId, context);
    console.error(`Project added: ${entry.projectName} (${projectId})`);
    this.emit('project-added', projectId);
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
    return Array.from(this.projects.values()).map(p => ({
      projectId: p.projectId,
      projectName: p.projectName,
      projectPath: p.originalProjectPath,  // Return original path for display
      instances: p.instances
    }));
  }

  /**
   * Manually add a project by path
   */
  async addProjectByPath(projectPath: string): Promise<string> {
    const stats = await stat(PathUtils.translatePath(projectPath)).catch(() => null);
    if (!stats?.isDirectory()) throw new UserError(`Folder not found: ${projectPath}`);

    const workspacePath = resolveGitWorkspaceRoot(projectPath);
    const workflowRootPath = resolveGitRoot(workspacePath);

    return this.exclusive(async () => {
      let entry = await this.registry.getProject(workspacePath);
      if (!entry) {
        // The process id of the dashboard stands in for an MCP server
        const projectId = await this.registry.registerProject(workspacePath, process.pid, { workflowRootPath });
        entry = await this.registry.getProjectById(projectId);
      }
      if (!entry) throw new Error(`Project was not registered: ${workspacePath}`);
      if (!this.projects.has(entry.projectId)) await this.addProject(entry);
      this.emit('projects-update', this.getProjectsList());
      return entry.projectId;
    });
  }

  /**
   * Manually remove a project
   */
  async removeProjectById(projectId: string): Promise<void> {
    await this.exclusive(async () => {
      await this.registry.unregisterProjectById(projectId);
      await this.removeProject(projectId);
      this.emit('projects-update', this.getProjectsList());
    });
  }

  /**
   * Stop the project manager
   */
  async stop(): Promise<void> {
    await this.registryWatcher?.close();
    this.registryWatcher = undefined;
    await this.exclusive(() => Promise.all([...this.projects.keys()].map(projectId => this.removeProject(projectId))));

    // Remove all listeners
    this.removeAllListeners();
  }
}

async function stopWatching({ watcher, approvalStorage }: ProjectContext): Promise<void> {
  await Promise.allSettled([watcher.stop(), approvalStorage.stop()]);
}
