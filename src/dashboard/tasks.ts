import { join } from 'path';
import { runExclusive } from '../core/atomic-file.js';
import { hasCode, UserError } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';
import { ParsedTask, parseTasksFromMarkdown, updateTaskStatus } from '../core/task-parser.js';
import { readProjectFile, writeProjectFile } from './project-files.js';
import type { ProjectContext } from './project-manager.js';

function getTasksPath(project: ProjectContext, specName: string): string {
  return join(PathUtils.getSpecPath(project.projectPath, specName), 'tasks.md');
}

export async function readTasks(project: ProjectContext, specName: string) {
  const { content, lastModified, version } = await readProjectFile(project, getTasksPath(project, specName));
  return { content, lastModified, version, parsed: parseTasksFromMarkdown(content) };
}

export interface TaskChange {
  status: ParsedTask['status'];
  reason?: string;
}

/** Returns the task and whether anything changed. Requests for the same file wait for each other. */
export function changeTaskStatus(
  project: ProjectContext,
  specName: string,
  taskId: string,
  { status, reason }: TaskChange
): Promise<{ task: ParsedTask; changed: boolean }> {
  const path = getTasksPath(project, specName);
  const attempt = async () => {
    const { content, version, parsed } = await readTasks(project, specName).catch(error => {
      throw hasCode(error, 'ENOENT') ? new UserError('Tasks file not found', 404) : error;
    });
    const task = parsed.tasks.find(candidate => candidate.id === taskId);
    if (!task) throw new UserError(`Task ${taskId} not found`, 404);

    const hasNewReason = status === 'blocked' && Boolean(reason) && reason !== task.blockedReason;
    if (task.status === status && !hasNewReason) return { task, changed: false };

    const updated = updateTaskStatus(content, taskId, status, reason);
    if (updated === content) throw new Error(`Failed to update task ${taskId} in ${path}`);
    await writeProjectFile(project, path, updated, { version });
    return { task: { ...task, status }, changed: true };
  };
  return runExclusive(path, async () => {
    // An agent may write the file at the same time. Then the change is made in its new text.
    for (let left = 5; ; left--) {
      try {
        return await attempt();
      } catch (error) {
        if (left === 0 || !(error instanceof UserError && error.statusCode === 409)) throw error;
      }
    }
  });
}
