import { promises as fs } from 'fs';
import { basename, dirname, join } from 'path';
import { changeApprovals, refersToSpec } from './approval-files.js';
import { runExclusive, writeFileAtomic } from './atomic-file.js';
import { readProjectText } from './document-file.js';
import { hasCode, UserError } from './errors.js';
import { isRecord } from './json-file.js';
import { PathUtils } from './path-utils.js';
import { getLastChange } from './spec-retention.js';

/** Moves a spec, together with its approvals, between the active specs and the archive. */
export class SpecArchiveService {
  private readonly bases: string[];

  constructor(private readonly projectPath: string) {
    // Path should already be translated by caller (ProjectManager)
    this.bases = PathUtils.getProjectBases(projectPath);
  }

  /** Returns the name in the archive. It gets a number when an older spec with this name is already there. */
  archiveSpec(specName: string): Promise<string> {
    return runExclusive(`archive of ${this.projectPath}`, () => this.archive(specName));
  }

  unarchiveSpec(specName: string): Promise<void> {
    return runExclusive(`archive of ${this.projectPath}`, () => this.unarchive(specName));
  }

  private async archive(specName: string): Promise<string> {
    const source = PathUtils.getSpecPath(this.projectPath, specName);
    if (!(await this.isThere(source))) throw new UserError(`Spec '${specName}' not found in active specs`);
    if (await isLink(source)) {
      throw new UserError(`Spec '${specName}' is a link to another folder. Archiving would take that folder away from others who use it.`);
    }

    const archivedName = await this.findFreeArchiveName(specName);
    await this.moveSpec(source, PathUtils.getArchiveSpecPath(this.projectPath, archivedName));
    const approvalsDir = PathUtils.getApprovalsPath(this.projectPath);
    if (!(await exists(approvalsDir))) return archivedName;
    await changeApprovals(approvalsDir, this.bases, async () => {
      await this.collectStrayApprovals(specName);
      await this.moveApprovals(
        { name: specName, dir: PathUtils.getSpecApprovalPath(this.projectPath, specName) },
        { name: archivedName, dir: PathUtils.getArchiveApprovalPath(this.projectPath, archivedName) }
      );
      // The spec itself has moved, so this is no reason to report a failure
    }).catch(error => console.error(`Could not move the approvals of ${specName}:`, error));
    return archivedName;
  }

  private async unarchive(specName: string): Promise<void> {
    const source = PathUtils.getArchiveSpecPath(this.projectPath, specName);
    const target = PathUtils.getSpecPath(this.projectPath, specName);
    if (!(await this.isThere(source))) throw new UserError(`Spec '${specName}' not found in archive`);
    await PathUtils.outsideAsMissing(PathUtils.ensureDirWithinBases(dirname(target), this.bases)).catch(error => {
      throw hasCode(error, 'ENOENT') ? new UserError(`Spec '${specName}' cannot be restored, because the folder of the active specs is missing or outside the project.`) : error;
    });
    if (await isLink(target) || await containsFiles(target)) {
      throw new UserError(`Spec '${specName}' already exists in active specs. Archive or rename that one first.`);
    }

    await removeEmptyFolders(target);
    await this.moveSpec(source, target);
    await this.moveApprovals(
      { name: specName, dir: PathUtils.getArchiveApprovalPath(this.projectPath, specName) },
      { name: specName, dir: PathUtils.getSpecApprovalPath(this.projectPath, specName) }
    );
  }

  async getSpecLocation(specName: string): Promise<'active' | 'archived' | 'not-found'> {
    if (await exists(PathUtils.getSpecPath(this.projectPath, specName))) return 'active';
    if (await exists(PathUtils.getArchiveSpecPath(this.projectPath, specName))) return 'archived';
    return 'not-found';
  }

  /** A link is there, wherever it leads. What is in a folder outside the project is not. */
  private isThere(path: string): Promise<boolean> {
    return PathUtils.resolveRealPathWithinBases(dirname(path), this.bases).then(parent => exists(join(parent, basename(path))), () => false);
  }

  private async findFreeArchiveName(specName: string): Promise<string> {
    for (let number = 1; ; number++) {
      const name = number === 1 ? specName : `${specName}-${number}`;
      const taken = await this.isThere(PathUtils.getArchiveSpecPath(this.projectPath, name)) ||
        await this.isThere(PathUtils.getArchiveApprovalPath(this.projectPath, name));
      if (!taken) return name;
    }
  }

  /** An agent may file an approval under another name than the spec. It has to go along with the spec as well. */
  private async collectStrayApprovals(specName: string): Promise<void> {
    const root = PathUtils.getApprovalsPath(this.projectPath);
    const target = PathUtils.getSpecApprovalPath(this.projectPath, specName);
    const folders = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const folder of folders.filter(entry => entry.isDirectory() && entry.name !== specName)) {
      for (const file of (await fs.readdir(join(root, folder.name)).catch(() => [])).filter(name => name.endsWith('.json'))) {
        try {
          const path = await PathUtils.resolveRealPathWithinBases(join(root, folder.name, file), this.bases);
          const approval: unknown = JSON.parse(await readProjectText(path));
          if (!isRecord(approval) || typeof approval.filePath !== 'string' || !refersToSpec(approval.filePath, specName)) continue;
          const newPath = join(await PathUtils.ensureDirWithinBases(target, this.bases), file);
          if (!(await exists(newPath))) await fs.rename(path, newPath);
        } catch (error) {
          console.error(`Could not move the approval ${file}:`, error);
        }
      }
    }
  }

  private async moveApprovals(from: { name: string; dir: string }, to: { name: string; dir: string }): Promise<void> {
    if (!(await exists(from.dir))) return;
    try {
      await this.move(from.dir, to.dir, { merge: true });
      if (from.name !== to.name) await renameSpecInApprovals(to.dir, from.name, to.name, this.bases);
    } catch (error) {
      // The spec itself has moved, so this is no reason to report a failure
      console.error(`Could not move the approvals of ${from.name}:`, error);
    }
  }

  /** An archived or restored spec counts as used now, so that no cleanup job takes it because of its old files. */
  private async moveSpec(from: string, to: string): Promise<void> {
    await this.move(from, to);
    try {
      // Moving a folder sets its change time, but not on every file system
      const now = new Date();
      if (await getLastChange(to) < now.getTime() - 60 * 60 * 1000) await fs.utimes(to, now, now);
    } catch (error) {
      console.error(`Could not note when ${basename(to)} was moved:`, error);
    }
  }

  /** With merge, files that are already at the target are replaced. A spec is never merged into another one. */
  private async move(from: string, to: string, { merge = false } = {}): Promise<void> {
    const source = await PathUtils.resolveRealPathWithinBases(from, this.bases);
    const parent = await PathUtils.ensureDirWithinBases(dirname(to), this.bases);
    const target = join(parent, basename(to));
    const isNew = !(await exists(target));
    if (!isNew) await PathUtils.resolveRealPathWithinBases(target, this.bases);
    if (!isNew && !merge) throw new Error(`${target} already exists`);
    try {
      await fs.rename(source, target);
      return;
    } catch (error) {
      // Another disk, or a folder that is in use on Windows
      const canCopy = hasCode(error, 'EXDEV', 'EPERM', 'EACCES', 'EBUSY') || (merge && hasCode(error, 'ENOTEMPTY', 'EEXIST'));
      if (!canCopy) throw error;
    }

    const lastChange = await getLastChange(source);
    try {
      await fs.cp(source, target, { recursive: true, force: merge, errorOnExist: !merge, preserveTimestamps: true, verbatimSymlinks: true });
      if (await getLastChange(source) !== lastChange) {
        throw new UserError('The spec changed while it was being copied. Nothing was moved, please try again.', 409);
      }
    } catch (error) {
      if (isNew) await fs.rm(target, { recursive: true, force: true });
      throw error;
    }
    await fs.rm(source, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function exists(path: string): Promise<boolean> {
  return fs.lstat(path).then(() => true, () => false);
}

async function isLink(path: string): Promise<boolean> {
  return fs.lstat(path).then(stats => stats.isSymbolicLink(), () => false);
}

/** Fails when the folder cannot be read, because then it may well contain files. */
async function containsFiles(dir: string): Promise<boolean> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
    return entries.some(entry => !entry.isDirectory());
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}

/** rmdir refuses a folder with a file in it, even one that was created a moment ago. */
async function removeEmptyFolders(dir: string): Promise<void> {
  if (!(await exists(dir))) return;
  for (const entry of await fs.readdir(dir)) await removeEmptyFolders(join(dir, entry));
  await fs.rmdir(dir);
}

/** Approvals name the spec in their file path. Without this they would point at another spec after a rename. */
async function renameSpecInApprovals(dir: string, from: string, to: string, bases: string[]): Promise<void> {
  const files = await fs.readdir(dir, { withFileTypes: true, recursive: true });
  for (const file of files.filter(entry => entry.isFile() && entry.name.endsWith('.json'))) {
    try {
      const path = await PathUtils.resolveRealPathWithinBases(join(file.parentPath, file.name), bases);
      const record: unknown = JSON.parse(await readProjectText(path));
      if (!isRecord(record) || typeof record.filePath !== 'string') continue;
      record.filePath = record.filePath.replace(`specs/${from}/`, () => `specs/${to}/`);
      if (record.categoryName === from) record.categoryName = to;
      await writeFileAtomic(path, JSON.stringify(record, null, 2));
    } catch (error) {
      console.error(`Could not update ${file.name}:`, error);
    }
  }
}
