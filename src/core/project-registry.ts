import { join, win32 } from 'path';
import { createHash } from 'crypto';
import { getGlobalDir } from './global-dir.js';
import { PathUtils } from './path-utils.js';
import { isRecord, JsonFile } from './json-file.js';
import {
  identifyProcess, isFromEarlierBoot, isProcessGone, isRunning, isSameProcess, type ProcessIdentity
} from './process-identity.js';

export interface ProjectInstance extends ProcessIdentity {
  registeredAt: string;
}

export interface ProjectRegistryEntry {
  projectId: string;
  projectPath: string;       // Workspace path (identity)
  workflowRootPath: string;  // Path where .spec-workflow is stored (shared root)
  projectName: string;
  instances: ProjectInstance[]; // Running MCP servers. Empty when no agent is connected
}

export interface RegisterProjectOptions {
  workflowRootPath?: string;
  projectName?: string;
}

/**
 * Generate a stable projectId from an absolute path
 * Uses SHA-1 hash encoded as base64url
 */
export function generateProjectId(absolutePath: string): string {
  const hash = createHash('sha1').update(absolutePath).digest('base64url');
  // Take first 16 characters for readability
  return hash.substring(0, 16);
}

/**
 * Build display name for a workspace.
 * - Main repo: "repo"
 * - Worktree: "repo · worktree"
 */
export function generateProjectDisplayName(workspacePath: string, workflowRootPath: string): string {
  // A container can hold the path of a Windows host
  const workspaceName = win32.basename(workspacePath);
  const repoName = win32.basename(workflowRootPath);

  if (workspacePath === workflowRootPath) {
    return repoName;
  }

  return `${repoName} · ${workspaceName}`;
}

type RegistryData = Record<string, ProjectRegistryEntry>;

/** Fills in fields that older versions did not write and drops entries that make no sense. */
function parseRegistry(raw: unknown): RegistryData {
  const registry: RegistryData = {};
  if (raw !== undefined && !isRecord(raw)) throw new Error('expected an object with projects');
  for (const [projectId, entry] of Object.entries(raw ?? {})) {
    if (!isRecord(entry) || typeof entry.projectPath !== 'string') continue;
    const projectPath = PathUtils.resolveProjectPath(entry.projectPath);
    const workflowRootPath = PathUtils.resolveProjectPath(typeof entry.workflowRootPath === 'string' ? entry.workflowRootPath || projectPath : projectPath);
    registry[projectId] = {
      ...entry,
      projectId,
      projectPath,
      workflowRootPath,
      projectName: typeof entry.projectName === 'string' && entry.projectName
        ? entry.projectName
        : generateProjectDisplayName(projectPath, workflowRootPath),
      instances: Array.isArray(entry.instances) ? entry.instances.filter(instance => Number.isInteger(instance?.pid)) : []
    };
  }
  return registry;
}

/** Servers before 3.0 did not write where they run. The dashboard then has to assume it is here. */
export function isInstanceRunning(instance: ProjectInstance): boolean {
  if (instance.host === undefined) return isRunning(instance.pid);
  return !isProcessGone(instance) && !isFromEarlierBoot(instance);
}

/**
 * The list of projects in activeProjects.json. Every MCP server and the dashboard write to it.
 * A project stays until the user removes it, so that its approvals can be answered at any time.
 */
export class ProjectRegistry {
  private readonly file = new JsonFile(join(getGlobalDir(), 'activeProjects.json'), parseRegistry);

  /** Adds the project, or updates it, and notes that an MCP server runs for it. */
  registerProject(projectPath: string, pid: number, options: RegisterProjectOptions = {}): Promise<string> {
    return this.save(projectPath, options, instances => {
      const identity = identifyProcess(pid);
      return instances.some(instance => isSameProcess(instance, identity))
        ? instances
        : [...instances, { ...identity, registeredAt: new Date().toISOString() }];
    });
  }

  /** Adds a project that has no MCP server of its own yet. */
  addProject(projectPath: string, options: RegisterProjectOptions = {}): Promise<string> {
    return this.save(projectPath, options, instances => instances);
  }

  private async save(
    projectPath: string,
    options: RegisterProjectOptions,
    change: (running: ProjectInstance[]) => ProjectInstance[]
  ): Promise<string> {
    const workspacePath = PathUtils.resolveProjectPath(projectPath);
    const workflowRootPath = PathUtils.resolveProjectPath(options.workflowRootPath || projectPath);
    const projectId = generateProjectId(workspacePath);

    await this.file.update(registry => {
      registry[projectId] = {
        ...registry[projectId],
        projectId,
        projectPath: workspacePath,
        workflowRootPath,
        projectName: options.projectName || generateProjectDisplayName(workspacePath, workflowRootPath),
        instances: change((registry[projectId]?.instances ?? []).filter(isInstanceRunning))
      };
    });
    return projectId;
  }

  /** Notes that an MCP server has stopped. The project stays. */
  async unregisterProject(projectPath: string, pid: number): Promise<void> {
    const projectId = generateProjectId(PathUtils.resolveProjectPath(projectPath));
    const identity = identifyProcess(pid);
    await this.file.update(registry => {
      const entry = registry[projectId];
      if (entry) entry.instances = entry.instances.filter(instance => !isSameProcess(instance, identity));
    });
  }

  /** Takes a project off the list. Its files stay, and it returns when an MCP server starts there. */
  async unregisterProjectById(projectId: string): Promise<void> {
    await this.file.update(registry => { delete registry[projectId]; });
  }

  async getAllProjects(): Promise<ProjectRegistryEntry[]> {
    return Object.values(await this.file.read());
  }

  async getProject(projectPath: string): Promise<ProjectRegistryEntry | null> {
    return this.getProjectById(generateProjectId(PathUtils.resolveProjectPath(projectPath)));
  }

  async getProjectById(projectId: string): Promise<ProjectRegistryEntry | null> {
    return (await this.file.read())[projectId] ?? null;
  }

  /** Forgets MCP servers that stopped without saying so. The projects stay. */
  async cleanupStaleInstances(): Promise<void> {
    await this.file.update(registry => {
      for (const entry of Object.values(registry)) entry.instances = entry.instances.filter(isInstanceRunning);
    });
  }

  /**
   * Get the registry file path for watching
   */
  getRegistryPath(): string {
    return this.file.path;
  }
}
