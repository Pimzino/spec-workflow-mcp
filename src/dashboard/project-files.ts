import { dirname } from 'path';
import { setTimeout as delay } from 'timers/promises';
import { runExclusive, withFileLock, writeFileAtomic } from '../core/atomic-file.js';
import { checkMarkdown, getVersion, readDocumentFile } from '../core/document-file.js';
import { hasCode, UserError } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';
import type { ProjectContext } from './project-manager.js';

/** What a person or a request started from. `version` is exact, `lastModified` is for clients that do not know it. */
export interface DocumentState {
  lastModified: string;
  version: string;
}

/** The folders of a project. All that is needed to read and write its files. */
export type ProjectFolders = Pick<ProjectContext, 'projectPath' | 'workspacePath'>;

export function getProjectBases(project: ProjectFolders): string[] {
  return PathUtils.getProjectBases(project.projectPath, project.workspacePath);
}

/** Read a project document. Refuses symlinks that lead out of the project. */
export async function readProjectFile(project: ProjectFolders, filePath: string): Promise<{ content: string } & DocumentState> {
  const realPath = await PathUtils.outsideAsMissing(PathUtils.resolveRealPathWithinBases(filePath, getProjectBases(project)));
  const { content, modifiedAt, version } = await readDocumentFile(checkMarkdown(realPath));
  return { content, lastModified: modifiedAt.toISOString(), version };
}

/** Null when there is no such file, or one that is never opened. Anything else that is wrong must not look as if it was not written yet. */
export async function readIfThere(...file: Parameters<typeof readProjectFile>) {
  return readProjectFile(...file).catch(error => {
    if (error instanceof UserError || hasCode(error, 'ENOENT')) return null;
    throw error;
  });
}

/**
 * Replaces a document, unless it is no longer the one the new text is based on. That is checked at the last
 * moment, so the work of an agent is not overwritten by accident. With `mustExist`, a file that was
 * deleted in the meantime stays deleted. Returns the state of exactly this text.
 */
export async function writeProjectFile(
  project: ProjectFolders,
  filePath: string,
  content: string,
  { mustExist, ...expected }: Partial<DocumentState> & { mustExist?: boolean } = {}
): Promise<DocumentState> {
  const realPath = await PathUtils.outsideAsMissing(PathUtils.resolveWritePathWithinBases(filePath, getProjectBases(project)));
  const modifiedAt = await writeFileAtomic(checkMarkdown(realPath), content, async () => {
    if (expected.version === undefined && expected.lastModified === undefined) return;
    // The file that is replaced, also when a link on the way to it moved in the meantime
    const read = () => readDocumentFile(realPath).catch(error => {
      if (hasCode(error, 'ENOENT')) return null;
      throw error;
    });
    let current = await read();
    // Windows says for a moment that a file is gone while an agent replaces it. An empty version expects no file.
    for (let attempt = 1; !current && expected.version !== '' && attempt <= 3; attempt++) {
      await delay(20);
      current = await read();
    }
    if (!current && mustExist) throw new UserError('The file was removed. Nothing was saved.', 404, ['host.fileMissing']);
    const isSame = !current ||
      (expected.version !== undefined ? current.version === expected.version : current.modifiedAt.toISOString() === expected.lastModified);
    if (!isSame) throw new UserError('The file changed on disk after you opened it', 409, ['host.fileChanged']);
  });
  return { lastModified: modifiedAt.toISOString(), version: getVersion(content) };
}

/**
 * Changes a file based on what is in it now. The dashboard and the VS Code extension wait for each other,
 * and when an agent writes it at the same time, `attempt` runs again with the new text.
 */
export function changeProjectFile<T>(project: ProjectFolders, filePath: string, attempt: () => Promise<T>): Promise<T> {
  // The lock is a file next to it, and nothing is written outside the project
  const checkFolder = () => PathUtils.outsideAsMissing(PathUtils.resolveRealPathWithinBases(dirname(filePath), getProjectBases(project)));
  return withFileLock(filePath, async () => {
    for (let left = 5; ; left--) {
      try {
        return await attempt();
      } catch (error) {
        if (left === 0 || !(error instanceof UserError && error.statusCode === 409)) throw error;
      }
    }
  }, checkFolder);
}

/** Save a spec document that a person edited. The spec must still be there: saving never brings one back. */
export function saveSpecDocument(
  project: ProjectFolders,
  filePath: string,
  { content, ...expected }: { content: string } & Partial<DocumentState>
): Promise<DocumentState> {
  return runExclusive(filePath, () => writeProjectFile(project, filePath, content, expected)).catch(error => {
    if (!hasCode(error, 'ENOENT')) throw error;
    throw new UserError('This spec was archived or removed. Nothing was saved.', 404);
  });
}

export function saveSteeringDocument(
  project: ProjectFolders,
  filePath: string,
  { content, ...expected }: { content: string } & Partial<DocumentState>
): Promise<DocumentState> {
  return runExclusive(filePath, async () => {
    await PathUtils.ensureDirWithinBases(dirname(filePath), getProjectBases(project));
    return writeProjectFile(project, filePath, content, expected);
  });
}
