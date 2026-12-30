import { isAbsolute, relative, resolve, sep } from 'path';
import { PathUtils } from '../core/path-utils.js';
import { ToolContext } from '../types.js';

export const START_DASHBOARD = 'npx -y @pimzino/spec-workflow-mcp@latest --dashboard';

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

/** Work out which project a call is about. Agents may pass their own projectPath. */
export function resolveProject(context: ToolContext, requestedPath?: string): ResolvedProject {
  let path = requestedPath ? PathUtils.translatePath(requestedPath) : context.projectPath;
  if (!path) {
    throw new Error('Project path is required but not provided in context or arguments');
  }

  // An agent in a git worktree passes the worktree, but its specs live in the main repository
  if (context.workspacePath && resolve(path) === resolve(context.workspacePath)) {
    path = context.projectPath;
  }

  const agentPath = toAgentPath(path);
  return { path, agentPath, agentWorkflowRoot: `${agentPath}/.spec-workflow` };
}

/** Agents receive absolute paths, so accept one back when it is inside the project. */
export function toProjectRelativePath(projectPath: string, filePath: string): string {
  const path = PathUtils.translatePath(filePath);
  if (!isAbsolute(path)) return filePath;

  const relativePath = relative(projectPath, path);
  if (relativePath.split(sep)[0] === '..' || isAbsolute(relativePath)) {
    throw new Error(`Security error: filePath must be inside the project folder ${toAgentPath(projectPath)}`);
  }
  return PathUtils.toUnixPath(relativePath);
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
