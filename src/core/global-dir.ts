import { chmod, mkdir, stat } from 'fs/promises';
import { homedir } from 'os';
import { join, resolve } from 'path';
import { hasCode } from './errors.js';

/**
 * Environment variable name for overriding the global directory location.
 * When set, all global state files will be stored in this location instead of ~/.spec-workflow-mcp
 * 
 * This is useful for sandboxed environments (e.g., Codex CLI with sandbox_mode=workspace-write)
 * where $HOME is read-only.
 * 
 * @example
 * // Set to an absolute path
 * SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx spec-workflow-mcp /workspace
 * 
 * // Set to a relative path (resolved against current working directory)
 * SPEC_WORKFLOW_HOME=./.spec-workflow-mcp npx spec-workflow-mcp /workspace
 */
export const SPEC_WORKFLOW_HOME_ENV = 'SPEC_WORKFLOW_HOME';

const DEFAULT_DIR_NAME = '.spec-workflow-mcp';

/**
 * Get the global directory path for storing spec-workflow-mcp state files.
 * 
 * Resolution order:
 * 1. SPEC_WORKFLOW_HOME environment variable (if set)
 *    - Relative paths are resolved against process.cwd()
 * 2. Default: ~/.spec-workflow-mcp
 * 
 * Files stored in this directory:
 * - activeProjects.json - Project registry
 * - activeSession.json - Dashboard session info
 * - settings.json - Global settings
 * - job-execution-history.json - Job execution history
 * - migration.log - Implementation log migration tracking
 * - audit.log - Dashboard requests
 * 
 * @returns The absolute path to the global directory
 */
export const getDefaultGlobalDir = () => join(homedir(), DEFAULT_DIR_NAME);

export function getGlobalDir(): string {
  const envPath = process.env[SPEC_WORKFLOW_HOME_ENV];
  
  // One spelling for each folder: start at login makes a name from it
  if (envPath) return resolve(envPath);
  
  // Default to ~/.spec-workflow-mcp
  return getDefaultGlobalDir();
}

/**
 * Only the owner needs the default folder. One that others may also write to was opened on purpose, such as
 * for a container with another user, so it stays as it is.
 */
async function keepPrivate(dir: string): Promise<void> {
  const { mode, uid } = await stat(dir);
  if (uid === process.getuid?.() && (mode & 0o077) !== 0 && (mode & 0o022) === 0) await chmod(dir, 0o700);
}

/** Creates the global directory and explains what to do when that is not allowed. */
export async function ensureGlobalDir(): Promise<void> {
  const dir = getGlobalDir();
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (dir === getDefaultGlobalDir()) await keepPrivate(dir);
  } catch (error) {
    if (hasCode(error, 'EACCES', 'EPERM')) console.error(getPermissionErrorHelp('create directory', dir));
    throw error;
  }
}

/**
 * Get a helpful error message for permission errors when accessing the global directory.
 * Suggests using SPEC_WORKFLOW_HOME environment variable.
 * 
 * @param operation - The operation that failed (e.g., "create directory", "write file")
 * @param path - The path that couldn't be accessed
 * @returns A formatted error message with suggestions
 */
export function getPermissionErrorHelp(operation: string, path: string): string {
  return `
Failed to ${operation}: ${path}

This error typically occurs in sandboxed environments where $HOME is read-only.

To fix this, set the SPEC_WORKFLOW_HOME environment variable to a writable location:

  SPEC_WORKFLOW_HOME=/path/to/writable/dir npx spec-workflow-mcp [project-path]

For example, to store state files in your workspace:

  SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx spec-workflow-mcp /workspace

Or use a relative path:

  SPEC_WORKFLOW_HOME=./.spec-workflow-mcp npx spec-workflow-mcp .
`.trim();
}

