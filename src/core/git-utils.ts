import { execFileSync } from 'child_process';
import { existsSync, readFileSync, statSync } from 'fs';
import { basename, dirname, join, resolve, win32 } from 'path';
import { hasCode, UserError } from './errors.js';
import { PathUtils } from './path-utils.js';

export const SPEC_WORKFLOW_SHARED_ROOT_ENV = 'SPEC_WORKFLOW_SHARED_ROOT';

const GIT_TIMEOUT_MS = 30_000;

/** Undefined when git has no answer, such as outside a repository, or is not installed. */
function git(cwd: string, ...args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: GIT_TIMEOUT_MS,
      // A dashboard that started at login has no console on Windows, so git would open one
      windowsHide: true
    }).trim();
  } catch (error) {
    // Going on without the answer would give a worktree specs of its own
    if (hasCode(error, 'ETIMEDOUT')) {
      throw new UserError(`git did not answer within ${GIT_TIMEOUT_MS / 1000} seconds in ${cwd}. The computer may be busy. Try again.`);
    }
  }
}

/**
 * For a path of the host in a container. git cannot help there: a worktree names its repository by the path
 * on the host. So this reads what git wrote, and answers with paths of the host.
 */
function readGitFolders(hostPath: string): { workspace: string; root: string } {
  const path = PathUtils.translatePath(hostPath);
  let workspace = path;
  while (!existsSync(join(workspace, '.git'))) {
    if (dirname(workspace) === workspace) return { workspace: hostPath, root: hostPath };
    workspace = dirname(workspace);
  }

  const onHost = (root: string) => ({ workspace: PathUtils.reverseTranslatePath(workspace), root: PathUtils.reverseTranslatePath(root) });
  const dotGit = join(workspace, '.git');
  if (!statSync(dotGit).isFile()) return onHost(workspace);

  const pointer = readFileSync(dotGit, 'utf-8').replace(/^gitdir:/, '').trim();
  const gitDir = resolve(workspace, PathUtils.translatePath(pointer));
  if (!existsSync(gitDir)) throw new UserError(`The container cannot reach the repository of this folder: ${pointer}. It must be inside HOST_PROJECT_ROOT.`);
  // Only a worktree has this file. A submodule keeps its own specs
  if (!existsSync(join(gitDir, 'commondir'))) return onHost(workspace);

  const commonDir = resolve(gitDir, readFileSync(join(gitDir, 'commondir'), 'utf-8').trim());
  if (basename(commonDir) === '.git') return onHost(dirname(commonDir));
  // The same rule as in resolveGitRoot for a submodule and a bare repository
  const submodule = readFileSync(join(commonDir, 'config'), 'utf-8').match(/^\s*worktree = (.+)$/m)?.[1];
  return onHost(submodule ? resolve(commonDir, submodule) : workspace);
}

const isHostPathInContainer = (path: string) => PathUtils.translatePath(path) !== path;

/**
 * Resolves the git workspace root directory.
 * For repositories and worktrees, this returns the top-level checked-out directory.
 *
 * @param projectPath - Any path inside the workspace
 * @returns Workspace root path, or original path when git is unavailable
 */
export function resolveGitWorkspaceRoot(projectPath: string): string {
  if (isHostPathInContainer(projectPath)) return readGitFolders(projectPath).workspace;
  return git(projectPath, 'rev-parse', '--show-toplevel') || projectPath;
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
  if (isHostPathInContainer(projectPath)) return readGitFolders(projectPath).root;

  // The .git folder of the main repository, absolute or relative to projectPath
  const commonDir = git(projectPath, 'rev-parse', '--git-common-dir');
  if (!commonDir || commonDir === '.git') return projectPath;

  const gitPath = commonDir.replace(/[\\/]worktrees[\\/][^\\/]+$/, '');
  const gitDir = win32.isAbsolute(gitPath) ? gitPath : resolve(projectPath, gitPath);
  if (basename(gitDir) === '.git') return dirname(gitDir);

  // A submodule keeps its data in <parent>/.git/modules/<name> and records its own folder in the config.
  // A bare repository has no such folder, so every worktree keeps its own specs.
  const submodule = git(projectPath, 'config', '--file', join(gitDir, 'config'), '--get', 'core.worktree');
  return submodule ? resolve(gitDir, submodule) : projectPath;
}
