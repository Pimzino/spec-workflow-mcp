import { promises as fs } from 'fs';
import { basename, dirname, join } from 'path';
import { writeFileAtomic } from './atomic-file.js';
import { hasCode, UserError } from './errors.js';
import { isRecord } from './json-file.js';
import { PathUtils } from './path-utils.js';

/** Moves a spec, together with its approvals, between the active specs and the archive. */
export class SpecArchiveService {
  private readonly bases: string[];

  constructor(private readonly projectPath: string) {
    // Path should already be translated by caller (ProjectManager)
    this.bases = PathUtils.getProjectBases(projectPath);
  }

  /** Returns the name in the archive. It gets a number when an older spec with this name is already there. */
  async archiveSpec(specName: string): Promise<string> {
    const source = PathUtils.getSpecPath(this.projectPath, specName);
    if (!(await exists(source))) throw new UserError(`Spec '${specName}' not found in active specs`);

    const archivedName = await this.findFreeArchiveName(specName);
    await this.move(source, PathUtils.getArchiveSpecPath(this.projectPath, archivedName));
    await this.moveApprovals(
      { name: specName, dir: PathUtils.getSpecApprovalPath(this.projectPath, specName) },
      { name: archivedName, dir: PathUtils.getArchiveApprovalPath(this.projectPath, archivedName) }
    );
    return archivedName;
  }

  async unarchiveSpec(specName: string): Promise<void> {
    const source = PathUtils.getArchiveSpecPath(this.projectPath, specName);
    const target = PathUtils.getSpecPath(this.projectPath, specName);
    if (!(await exists(source))) throw new UserError(`Spec '${specName}' not found in archive`);
    if (await containsFiles(target)) {
      throw new UserError(`Spec '${specName}' already exists in active specs. Archive or rename that one first.`);
    }

    await this.move(source, target);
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

  private async findFreeArchiveName(specName: string): Promise<string> {
    for (let number = 1; ; number++) {
      const name = number === 1 ? specName : `${specName}-${number}`;
      const taken = await exists(PathUtils.getArchiveSpecPath(this.projectPath, name)) ||
        await exists(PathUtils.getArchiveApprovalPath(this.projectPath, name));
      if (!taken) return name;
    }
  }

  private async moveApprovals(from: { name: string; dir: string }, to: { name: string; dir: string }): Promise<void> {
    if (!(await exists(from.dir))) return;
    try {
      await this.move(from.dir, to.dir);
      if (from.name !== to.name) await renameSpecInApprovals(to.dir, from.name, to.name, this.bases);
    } catch (error) {
      // The spec itself has moved, so this is no reason to report a failure
      console.error(`Could not move the approvals of ${from.name}:`, error);
    }
  }

  private async move(from: string, to: string): Promise<void> {
    const source = await PathUtils.resolveRealPathWithinBases(from, this.bases);
    const parent = await PathUtils.ensureDirWithinBases(dirname(to), this.bases);
    const target = join(parent, basename(to));
    const isNew = !(await exists(target));
    if (!isNew) await PathUtils.resolveRealPathWithinBases(target, this.bases);
    try {
      await fs.rename(source, target);
    } catch (error) {
      // Another disk, a folder that is in use on Windows, or leftovers at the target
      if (!hasCode(error, 'EXDEV', 'EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY', 'EEXIST')) throw error;
      try {
        await fs.cp(source, target, { recursive: true, force: true, preserveTimestamps: true });
      } catch (copyError) {
        if (isNew) await fs.rm(target, { recursive: true, force: true });
        throw copyError;
      }
      await fs.rm(source, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

async function exists(path: string): Promise<boolean> {
  return fs.access(path).then(() => true, () => false);
}

async function containsFiles(dir: string): Promise<boolean> {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.some(entry => !entry.isDirectory());
}

/** Approvals name the spec in their file path. Without this they would point at another spec after a rename. */
async function renameSpecInApprovals(dir: string, from: string, to: string, bases: string[]): Promise<void> {
  const files = await fs.readdir(dir, { withFileTypes: true, recursive: true });
  for (const file of files.filter(entry => entry.isFile() && entry.name.endsWith('.json'))) {
    try {
      const path = await PathUtils.resolveRealPathWithinBases(join(file.parentPath, file.name), bases);
      const record: unknown = JSON.parse(await fs.readFile(path, 'utf-8'));
      if (!isRecord(record) || typeof record.filePath !== 'string') continue;
      record.filePath = record.filePath.replace(`specs/${from}/`, () => `specs/${to}/`);
      if (record.categoryName === from) record.categoryName = to;
      await writeFileAtomic(path, JSON.stringify(record, null, 2));
    } catch (error) {
      console.error(`Could not update ${file.name}:`, error);
    }
  }
}
