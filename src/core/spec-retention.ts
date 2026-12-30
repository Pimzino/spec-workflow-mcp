import { promises as fs } from 'fs';
import { join } from 'path';
import { isApprovalRecord, readSnapshotMetadata, refersToSpec } from './approval-files.js';
import { NotAFileError, readProjectText } from './document-file.js';
import { hasCode, UserError } from './errors.js';
import { PathUtils } from './path-utils.js';

/** What an approval file, or the folder it was in, says about when a spec was last used. */
export interface ApprovalTrace {
  folder: string;
  categoryName?: string;
  filePath?: string;
  isWaiting: boolean;
  changedAt: number;
}

/**
 * Decides whether a cleanup job may take a spec: an active one goes to the archive, an archived one is deleted.
 * It may not while somebody has to answer, nor when anything about it changed since the cutoff.
 */
export async function maySpecBeCleanedUp(name: string, specDir: string, traces: ApprovalTrace[], cutoff: number): Promise<boolean> {
  const related = traces.filter(trace => isRelated(trace, name));
  if (related.some(trace => trace.isWaiting || !(trace.changedAt < cutoff))) return false;
  return await getLastChange(specDir) < cutoff;
}

/** A spec is recognised by any of its marks, in any spelling. A mistake here must leave a spec alone. */
function isRelated({ folder, categoryName, filePath }: ApprovalTrace, name: string): boolean {
  const simplify = (text: string) => text.normalize('NFC').toLowerCase();
  const wanted = simplify(name);
  return simplify(folder) === wanted ||
    (categoryName !== undefined && simplify(categoryName) === wanted) ||
    (filePath !== undefined && refersToSpec(simplify(filePath), wanted));
}

/** Reads the active and the archived approvals of a project. Fails if any of them cannot be read. */
export async function readApprovalTraces(projectPath: string): Promise<ApprovalTrace[]> {
  const bases = PathUtils.getProjectBases(projectPath);
  const traces: ApprovalTrace[] = [];
  for (const root of [PathUtils.getApprovalsPath(projectPath), PathUtils.getArchiveApprovalPath(projectPath, '')]) {
    for (const entry of await readDirectory(root, bases)) {
      if (entry.isFile()) continue;
      const dir = join(root, entry.name);
      const files = (await readDirectory(dir, bases)).filter(file => file.name.endsWith('.json')).map(file => join(dir, file.name));
      for (const path of files) {
        const trace = await readTrace(path, () => readApprovalFile(path, bases));
        if (trace) traces.push({ folder: entry.name, ...trace });
      }
      for (const document of await readDirectory(join(dir, '.snapshots'), bases)) {
        if (document.isFile()) continue; // Such as .DS_Store
        const path = join(dir, '.snapshots', document.name, 'metadata.json');
        const trace = await readTrace(path, async () => ({
          filePath: (await readSnapshotMetadata(path, bases)).filePath, isWaiting: false, changedAt: await getChangeTime(path)
        }));
        if (trace) traces.push({ folder: entry.name, ...trace });
      }
      // Agents delete an approval after they have read the answer. The folder remembers when.
      traces.push({ folder: entry.name, isWaiting: false, changedAt: await getChangeTime(dir) });
    }
  }
  return traces;
}

type FileTrace = Omit<ApprovalTrace, 'folder'>;

async function readApprovalFile(path: string, bases: string[]): Promise<FileTrace> {
  const realPath = await PathUtils.resolveRealPathWithinBases(path, bases);
  const approval: unknown = JSON.parse(await readProjectText(realPath));
  if (!isApprovalRecord(approval)) throw new Error('not an approval');
  const { status, filePath, categoryName, createdAt, respondedAt } = approval;
  const dates = [createdAt, ...(respondedAt ? [respondedAt] : [])].map(date => Date.parse(date));
  return {
    filePath,
    categoryName: typeof categoryName === 'string' ? categoryName : undefined,
    isWaiting: !['approved', 'rejected', 'needs-revision'].includes(status),
    // A date that makes no sense becomes NaN, which is never before the cutoff
    changedAt: Math.max(await getChangeTime(realPath), ...dates)
  };
}

async function readTrace(path: string, read: () => Promise<FileTrace>): Promise<FileTrace | null> {
  try {
    return await read();
  } catch (error) {
    // Something else in the place of an approval is no reason to delete a spec
    if (hasCode(error, 'ENOENT') && !(error instanceof NotAFileError)) return null; // Deleted a moment ago
    throw cannotRead(path, error);
  }
}

async function readDirectory(path: string, bases: string[]) {
  try {
    return await fs.readdir(await PathUtils.resolveRealPathWithinBases(path, bases), { withFileTypes: true });
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw cannotRead(path, error);
  }
}

function cannotRead(path: string, error: unknown): UserError {
  console.error(`Cannot read the approval data in ${path}:`, error);
  return new UserError('Some approvals could not be read, so no specs were archived or deleted in that project. The dashboard log names the file.');
}

/** The newest change of anything in a folder, or of a single file. */
export async function getLastChange(dir: string): Promise<number> {
  const entries = await fs.readdir(dir, { recursive: true });
  return Math.max(...await Promise.all([dir, ...entries.map(entry => join(dir, entry))].map(getChangeTime)));
}

/**
 * Restoring and copying often keep the old modification time. The system sets the change time itself.
 * Creation times are missing on some file systems.
 */
async function getChangeTime(path: string): Promise<number> {
  const { mtimeMs, ctimeMs } = await fs.lstat(path);
  return Math.max(mtimeMs, ctimeMs);
}
