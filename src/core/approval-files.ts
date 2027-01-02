import { existsSync, promises as fs } from 'fs';
import { join, posix } from 'path';
import { withFileLock } from './atomic-file.js';
import { readProjectText } from './document-file.js';
import { hasCode, UserError } from './errors.js';
import { isRecord } from './json-file.js';
import { PathUtils } from './path-utils.js';
import type { ReviewStatus } from '../types.js';

/** The part of an approval that decides the status of a document. ApprovalStorage owns the full format. */
export interface ApprovalRecord {
  id: string;
  title: string;
  filePath: string;
  categoryName?: string;
  status: 'pending' | 'approved' | 'rejected' | 'needs-revision';
  createdAt: string;
  respondedAt?: string;
  /** Decided while there was no document. It says nothing about a text that is there later. */
  withoutDocument?: boolean;
  /** The version of the text the decision is about: the SHA-256 of the file as base64url. */
  documentVersion?: string;
}

export interface FileSnapshotMetadata {
  filePath: string;
  currentVersion: number;
  snapshots: {
    version: number;
    filename: string;
    timestamp: string;
    trigger: string;
    approvalId: string;
    approvalTitle: string;
    revoked?: boolean; // The approval was undone or followed by a rejection
  }[];
}

function isTextOrMissing(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

/** Approval files can come from anybody. Everything that is shown or compared somewhere must have its type. */
export function isApprovalRecord(value: unknown): value is ApprovalRecord {
  return isRecord(value) &&
    ['id', 'title', 'filePath', 'status', 'createdAt'].every(key => typeof value[key] === 'string') &&
    ['type', 'category', 'categoryName', 'respondedAt', 'response', 'annotations', 'documentVersion'].every(key => isTextOrMissing(value[key])) &&
    areComments(value.comments) && areComments(value.commentsBefore);
}

/** VS Code writes other fields than the dashboard, such as `text` for `comment`. Neither has to be there. */
export function areComments(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return Array.isArray(value) && value.every(comment => isRecord(comment) &&
    ['id', 'type', 'comment', 'text', 'selectedText', 'timestamp'].every(key => isTextOrMissing(comment[key])) &&
    ['startOffset', 'endOffset', 'lineNumber'].every(key => comment[key] === undefined || comment[key] === null || Number.isFinite(comment[key])));
}

export function hasKnownStatus(status: unknown): boolean {
  return typeof status === 'string' && ['pending', 'approved', 'rejected', 'needs-revision'].includes(status);
}

/** Whether a path names a file of this spec, with either kind of slash. */
export function refersToSpec(filePath: string, specName: string): boolean {
  return `/${posix.normalize(filePath.replace(/\\/g, '/'))}`.includes(`/specs/${specName}/`);
}

/**
 * Runs one change of the reviews of a project at a time, also when a spec moves together with them. The dashboard, VS Code
 * and agents wait for each other, whatever path each of them has for the project. The lock is .spec-workflow/approvals.lock:
 * in the folder itself, a spec could have the same name.
 */
export async function changeReviews<T>(projectPath: string, task: () => Promise<T>): Promise<T> {
  // Without .spec-workflow there is nothing to change, and the task knows how to say that
  if (!existsSync(PathUtils.getWorkflowRoot(projectPath))) return task();
  const path = PathUtils.getApprovalsPath(projectPath);
  return withFileLock(path, task).catch((error: NodeJS.ErrnoException) => {
    const isReadOnly = hasCode(error, 'EACCES', 'EPERM', 'EROFS') && error.path === `${path}.lock`;
    throw isReadOnly ? new UserError('Nothing was saved, because the folder .spec-workflow is read-only.', 507) : error;
  });
}

/** Approval files may be half-written or edited by hand. Such files are skipped. */
export async function readApprovals(dir: string, bases: string[]): Promise<ApprovalRecord[]> {
  const files = await fs.readdir(dir).catch(() => []);
  const approvals: ApprovalRecord[] = [];
  for (const file of files.filter(name => name.endsWith('.json'))) {
    try {
      const realPath = await PathUtils.resolveRealPathWithinBases(join(dir, file), bases);
      const approval: unknown = JSON.parse(await readProjectText(realPath));
      if (isApprovalRecord(approval) && hasKnownStatus(approval.status)) approvals.push(approval);
    } catch {
      // Skip it
    }
  }
  return approvals;
}

/** Metadata lives in the repository, so it can come from anybody. Its values end up in file names. */
export async function readSnapshotMetadata(metadataPath: string, bases: string[]): Promise<FileSnapshotMetadata> {
  const realPath = await PathUtils.resolveRealPathWithinBases(metadataPath, bases);
  const metadata = JSON.parse(await readProjectText(realPath)) as FileSnapshotMetadata;
  const valid =
    Number.isSafeInteger(metadata?.currentVersion) &&
    metadata.currentVersion >= 0 &&
    Array.isArray(metadata.snapshots) &&
    metadata.snapshots.every(snapshot => /^snapshot-\d+\.json$/.test(snapshot?.filename));
  if (!valid) throw new Error(`Invalid snapshot metadata: ${metadataPath}`);
  return metadata;
}

export interface ReviewedDocument {
  fileName: string; // Such as design.md
  content: string;
  version: string;
  changedAt: Date;
}

/**
 * Agents delete an approval once it is approved, so its snapshot is often the only trace of the decision.
 * A decision counts only for the content it was made on.
 */
export async function getReviewStatus(
  document: ReviewedDocument,
  specName: string,
  approvals: ApprovalRecord[],
  approvalsDir: string,
  bases: string[]
): Promise<ReviewStatus> {
  const documentPath = `specs/${specName}/${document.fileName}`;
  const isAbout = (filePath: unknown) => typeof filePath === 'string' && filePath.replace(/\\/g, '/').endsWith(documentPath);

  const latest = approvals
    .filter(approval => isAbout(approval.filePath))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (latest?.status === 'pending') return 'in-review';

  const recorded = latest && {
    status: latest.status === 'approved' ? 'approved' as const : 'changes-requested' as const,
    decidedAt: latest.respondedAt ?? ''
  };

  const snapshotsDir = join(approvalsDir, '.snapshots', document.fileName);
  const metadata = await readSnapshotMetadata(join(snapshotsDir, 'metadata.json'), bases).catch(() => null);
  const snapshot = isAbout(metadata?.filePath)
    ? metadata?.snapshots.filter(entry => !entry.revoked && (entry.trigger === 'approved' || entry.trigger === 'revision_requested')).at(-1)
    : undefined;
  const isDecidedText = latest?.documentVersion === document.version;
  const isOvertaken = snapshot && snapshot.approvalId !== latest?.id && snapshot.timestamp > (recorded?.decidedAt ?? '');
  if (recorded && isDecidedText && !isOvertaken) return recorded.status;
  if (snapshot) {
    const status = snapshot.trigger === 'approved' ? 'approved' : 'changes-requested';
    const isNewest = !recorded || snapshot.timestamp > recorded.decidedAt ||
      (snapshot.approvalId === latest.id && status === recorded.status);
    if (isNewest) {
      const reviewed = await readSnapshotContent(join(snapshotsDir, snapshot.filename), bases);
      return reviewed !== null && comparable(reviewed) === comparable(document.content) ? status : 'draft';
    }
  }

  // Without a snapshot, another version may still be the same text to a person, but nobody can tell
  if (latest?.documentVersion || latest?.withoutDocument) return 'draft';
  return recorded && document.changedAt.toISOString() <= recorded.decidedAt ? recorded.status : 'draft';
}

async function readSnapshotContent(path: string, bases: string[]): Promise<string | null> {
  try {
    const realPath = await PathUtils.resolveRealPathWithinBases(path, bases);
    const snapshot: unknown = JSON.parse(await readProjectText(realPath));
    return isRecord(snapshot) && typeof snapshot.content === 'string' ? snapshot.content : null;
  } catch {
    return null;
  }
}

/** Working on approved tasks ticks their boxes. That, and other line endings, are not a new version. */
function comparable(content: string): string {
  return content
    .replace(/\r\n/g, '\n')
    .replace(/^(\s*[-*]\s+)\[[ x~-]\]/gm, '$1[ ]')
    .replace(/^\s*[-*]\s+_Blocked:.*_\s*\n/gm, '')
    .trimEnd();
}
