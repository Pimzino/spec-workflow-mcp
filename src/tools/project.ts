import { realpathSync } from 'fs';
import { dirname, isAbsolute, relative, resolve } from 'path';
import { PathUtils } from '../core/path-utils.js';
import { ToolContext } from '../types.js';

/** For a server that works for all projects. */
export const PROJECT_PATH_DESCRIPTION =
  'Absolute path of the project you work in, on every call. In a git worktree, use the path of the worktree.';

export const START_DASHBOARD = 'npx -y @pimzino/spec-workflow-mcp@latest --dashboard';

const PROJECT_FOLDER_ERROR = 'filePath must name a file, not the project folder';

export interface ResolvedProject {
  /** Folder that holds .spec-workflow, as this process sees it */
  path: string;
  /** The same folder as the agent sees it. Differs from path in Docker */
  agentPath: string;
  /** The .spec-workflow folder as the agent sees it */
  agentWorkflowRoot: string;
}

function toAgentPath(path: string): string {
  return PathUtils.toUnixPath(PathUtils.reverseTranslatePath(path));
}

/**
 * One spelling per folder, for comparisons only. Windows knows a folder by several:
 * C:\ and c:/, or RUNNER~1 for a longer name. Links also give a folder a second path.
 */
function canonicalPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

/** Work out which project a call is about. Agents may pass their own projectPath. */
export function resolveProject(context: ToolContext, requestedPath?: string): ResolvedProject {
  let path = requestedPath ? PathUtils.translatePath(requestedPath) : context.projectPath;
  if (!path) {
    throw new Error('Project path is required but not provided in context or arguments');
  }

  // An agent in a git worktree passes the worktree, but its specs live in the main repository
  if (context.workspacePath && canonicalPath(path) === canonicalPath(context.workspacePath)) {
    path = context.projectPath;
  }

  const agentPath = toAgentPath(path);
  return { path, agentPath, agentWorkflowRoot: `${agentPath}/.spec-workflow` };
}

/** Agents receive absolute paths, so accept one back when it is inside the project. */
export function toProjectRelativePath(projectPath: string, filePath: string): string {
  const translatedPath = PathUtils.translatePath(filePath);
  if (resolve(projectPath, translatedPath) === resolve(projectPath)) throw new Error(PROJECT_FOLDER_ERROR);
  if (!isAbsolute(translatedPath)) return filePath;

  // Walk up to the project instead of comparing text, because the agent may spell the folder differently
  const path = resolve(translatedPath);
  const project = canonicalPath(projectPath);
  let folder = path;
  while (canonicalPath(folder) !== project) {
    if (dirname(folder) === folder) {
      throw new Error(`Security error: filePath must be inside the project folder ${toAgentPath(projectPath)}`);
    }
    folder = dirname(folder);
  }
  if (folder === path) throw new Error(PROJECT_FOLDER_ERROR);
  return PathUtils.toUnixPath(relative(folder, path));
}

/** The lines that tell an agent where to work. Each prompt states them once. */
export function describeProject(context: ToolContext): string {
  const { agentWorkflowRoot } = resolveProject(context);
  const lines = [
    `- Project: ${toAgentPath(context.workspacePath ?? context.projectPath)}`,
    `- Workflow folder: ${agentWorkflowRoot}`,
    '- Every `.spec-workflow/` path below is inside the workflow folder. Use the full path when you read or write these files, because your working directory can be a different folder. Source code stays in the project.'
  ];
  if (context.dashboardUrl) {
    lines.push(`- Dashboard: ${context.dashboardUrl}`);
  }
  return lines.join('\n');
}
