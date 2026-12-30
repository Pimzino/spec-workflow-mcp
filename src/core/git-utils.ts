import { execFileSync } from 'child_process';
import { basename, dirname, join, resolve, win32 } from 'path';

export const SPEC_WORKFLOW_SHARED_ROOT_ENV = 'SPEC_WORKFLOW_SHARED_ROOT';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 5000
  }).trim();
}

/**
 * Resolves the git workspace root directory.
 * For repositories and worktrees, this returns the top-level checked-out directory.
 *
 * @param projectPath - Any path inside the workspace
 * @returns Workspace root path, or original path when git is unavailable
 */
export function resolveGitWorkspaceRoot(projectPath: string): string {
  try {
    return git(projectPath, 'rev-parse', '--show-toplevel') || projectPath;
  } catch {
    return projectPath;
  }
}

/**
 * Resolves the git root directory for storing shared specs.
 * In worktrees, this returns the main repository path so all worktrees share specs.
 *
 * @param projectPath - The current project/worktree path
 * @returns The resolved path (main repo for worktrees, or original path)
 */
export function resolveGitRoot(projectPath: string): string {
  // Check for explicit override first
  const explicitRoot = process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV]?.trim();
  if (explicitRoot) {
    return explicitRoot;
  }

  try {
    // The .git folder of the main repository, absolute or relative to projectPath
    const commonDir = git(projectPath, 'rev-parse', '--git-common-dir');
    if (commonDir === '.git') return projectPath;

    const gitPath = commonDir.replace(/[\\/]worktrees[\\/][^\\/]+$/, '');
    const gitDir = win32.isAbsolute(gitPath) ? gitPath : resolve(projectPath, gitPath);
    if (basename(gitDir) === '.git') return dirname(gitDir);

    // A submodule keeps its data in <parent>/.git/modules/<name> and records its own folder in the config.
    // A bare repository has no such folder, so every worktree keeps its own specs.
    return resolve(gitDir, git(projectPath, 'config', '--file', join(gitDir, 'config'), '--get', 'core.worktree'));
  } catch {
    // Not a git repo, a bare one, or git unavailable
    return projectPath;
  }
}
