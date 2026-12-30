import { promises as fs } from 'fs';
import { dirname } from 'path';
import { runExclusive, writeFileAtomic } from '../core/atomic-file.js';
import { hasCode, UserError } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';
import type { ProjectContext } from './project-manager.js';

/** The folders of a project. All that is needed to read and write its files. */
export type ProjectFolders = Pick<ProjectContext, 'projectPath' | 'workspacePath'>;

export function getProjectBases(project: ProjectFolders): string[] {
  return PathUtils.getProjectBases(project.projectPath, project.workspacePath);
}

/** Read a project document. Refuses symlinks that lead out of the project. */
export async function readProjectFile(project: ProjectFolders, filePath: string): Promise<{ content: string; lastModified: string }> {
  const realPath = await PathUtils.resolveRealPathWithinBases(filePath, getProjectBases(project));
  const [content, stats] = await Promise.all([fs.readFile(realPath, 'utf-8'), fs.stat(realPath)]);
  return { content, lastModified: stats.mtime.toISOString() };
}

export async function writeProjectFile(project: ProjectFolders, filePath: string, content: string): Promise<void> {
  const bases = getProjectBases(project);
  await PathUtils.ensureDirWithinBases(dirname(filePath), bases);
  await writeFileAtomic(await PathUtils.resolveWritePathWithinBases(filePath, bases), content);
}

/**
 * Save a document that a person edited. `lastModified` is the version they started from. When the file
 * changed since then, nothing is written, so the work of an agent is never overwritten by accident.
 */
export async function saveDocument(
  project: ProjectFolders,
  filePath: string,
  { content, lastModified }: { content: string; lastModified?: string }
): Promise<string> {
  return runExclusive(filePath, async () => {
    if (lastModified !== undefined) {
      const current = await readProjectFile(project, filePath).catch(error => {
        if (hasCode(error, 'ENOENT')) return null;
        throw error;
      });
      if (current && current.lastModified !== lastModified) {
        throw new UserError('The file changed on disk after you opened it', 409);
      }
    }
    await writeProjectFile(project, filePath, content);
    return (await readProjectFile(project, filePath)).lastModified;
  });
}
