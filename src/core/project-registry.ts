import { basename, join, resolve } from 'path';
import { createHash } from 'crypto';
import { getGlobalDir } from './global-dir.js';
import { isRecord, JsonFile } from './json-file.js';

export interface ProjectInstance {
  pid: number;
  registeredAt: string;
}

export interface ProjectRegistryEntry {
  projectId: string;
  projectPath: string;       // Workspace path (identity)
  workflowRootPath: string;  // Path where .spec-workflow is stored (shared root)
  projectName: string;
  instances: ProjectInstance[];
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
  const workspaceName = basename(workspacePath);
  const repoName = basename(workflowRootPath);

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
    const projectPath = resolve(entry.projectPath);
    const workflowRootPath = resolve(typeof entry.workflowRootPath === 'string' ? entry.workflowRootPath || projectPath : projectPath);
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

/** The list of projects in activeProjects.json. Every MCP server and the dashboard write to it. */
export class ProjectRegistry {
  private readonly file = new JsonFile(join(getGlobalDir(), 'activeProjects.json'), parseRegistry);

  /**
   * Check if a process is still running
   * Note: When running in Docker with path translation, we can't check host PIDs,
   * so we assume processes are alive if path translation is enabled.
   */
  private isProcessAlive(pid: number): boolean {
    // If path translation is enabled, we're in Docker and can't check host PIDs
    const hostPrefix = process.env.SPEC_WORKFLOW_HOST_PATH_PREFIX;
    const containerPrefix = process.env.SPEC_WORKFLOW_CONTAINER_PATH_PREFIX;
    if (hostPrefix && containerPrefix) {
      // Can't verify host PIDs from inside Docker, assume alive
      return true;
    }

    try {
      // Sending signal 0 checks if process exists without actually sending a signal
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Register a project in the global registry
   * Self-healing: If a project exists with dead PIDs, cleans them up and adds new PID
   * Multi-instance: Allows unlimited MCP server instances per project
   */
  async registerProject(projectPath: string, pid: number, options: RegisterProjectOptions = {}): Promise<string> {
    const workspacePath = resolve(projectPath);
    const workflowRootPath = resolve(options.workflowRootPath || projectPath);
    const projectId = generateProjectId(workspacePath);

    await this.file.update(registry => {
      const instances = (registry[projectId]?.instances ?? []).filter(instance => this.isProcessAlive(instance.pid));
      if (!instances.some(instance => instance.pid === pid)) {
        instances.push({ pid, registeredAt: new Date().toISOString() });
      }
      registry[projectId] = {
        ...registry[projectId],
        projectId,
        projectPath: workspacePath,
        workflowRootPath,
        projectName: options.projectName || generateProjectDisplayName(workspacePath, workflowRootPath),
        instances
      };
    });
    return projectId;
  }

  /**
   * Unregister a project from the global registry by path
   * If pid is provided, only removes that specific instance
   * If no pid provided, removes the entire project (backwards compat)
   */
  async unregisterProject(projectPath: string, pid?: number): Promise<void> {
    const projectId = generateProjectId(resolve(projectPath));
    await this.file.update(registry => {
      const entry = registry[projectId];
      if (!entry) return;
      entry.instances = pid === undefined ? [] : entry.instances.filter(instance => instance.pid !== pid);
      if (entry.instances.length === 0) delete registry[projectId];
    });
  }

  async unregisterProjectById(projectId: string): Promise<void> {
    await this.file.update(registry => { delete registry[projectId]; });
  }

  async getAllProjects(): Promise<ProjectRegistryEntry[]> {
    return Object.values(await this.file.read());
  }

  async getProject(projectPath: string): Promise<ProjectRegistryEntry | null> {
    return this.getProjectById(generateProjectId(resolve(projectPath)));
  }

  async getProjectById(projectId: string): Promise<ProjectRegistryEntry | null> {
    return (await this.file.read())[projectId] ?? null;
  }

  /**
   * Clean up stale instances (where the process is no longer running)
   * Projects with no live instances are removed entirely
   * Returns the count of removed instances
   */
  async cleanupStaleProjects(): Promise<number> {
    return this.file.update(registry => {
      let removed = 0;
      for (const [projectId, entry] of Object.entries(registry)) {
        const live = entry.instances.filter(instance => this.isProcessAlive(instance.pid));
        const dead = entry.instances.length - live.length;
        if (dead === 0) continue;
        removed += dead;
        entry.instances = live;
        if (live.length === 0) delete registry[projectId];
      }
      return removed;
    });
  }

  /**
   * Get the registry file path for watching
   */
  getRegistryPath(): string {
    return this.file.path;
  }
}
