import { EventEmitter } from 'events';
import { promises as fs } from 'fs';
import { join, isAbsolute, normalize, relative, resolve, basename } from 'path';
import { diffLines, type Change } from 'diff';
import { areComments, changeReviews, type FileSnapshotMetadata, hasKnownStatus, isApprovalRecord, readSnapshotMetadata } from '../core/approval-files.js';
import { writeFileAtomic } from '../core/atomic-file.js';
import { type DocumentFile, readDocumentFile, readProjectText } from '../core/document-file.js';
import { hasCode, UserError } from '../core/errors.js';
import { isRecord } from '../core/json-file.js';
import { PathUtils } from '../core/path-utils.js';
import { FolderWatch } from './watch-files.js';

export interface ApprovalComment {
  id?: string;
  type: 'selection' | 'general';
  selectedText?: string;
  comment: string;
  timestamp: string;
  lineNumber?: number;
  characterPosition?: number;
  startOffset?: number; // Position of the selected text in the file
  endOffset?: number;
  highlightColor?: string; // Color for highlighting the selected text
}

export interface DocumentSnapshot {
  id: string;
  approvalId: string;
  approvalTitle: string;
  version: number;
  timestamp: string;
  trigger: 'initial' | 'revision_requested' | 'approved' | 'manual';
  status: 'pending' | 'approved' | 'rejected' | 'needs-revision';
  content: string;
  fileStats: {
    size: number;
    lines: number;
    lastModified: string;
  };
  comments?: ApprovalComment[];
  annotations?: string;
}

function isSnapshot(value: unknown): value is DocumentSnapshot {
  return isRecord(value) && Number.isSafeInteger(value.version) && hasKnownStatus(value.status) && areComments(value.comments) &&
    ['id', 'approvalId', 'approvalTitle', 'timestamp', 'trigger', 'content'].every(key => typeof value[key] === 'string');
}

/** One decision per review. To decide again, a person takes the first one back. */
function assertPending({ status }: ApprovalRequest): void {
  if (status !== 'pending') throw new UserError('This review already has a decision', 422);
}

/** Writes down who does it. Returns what to call afterwards, with whether it was saved. */
export type Recorder = (approval: ApprovalRequest) => (saved: boolean) => void;

export interface DiffResult {
  additions: number;
  deletions: number;
  changes: number;
  chunks: DiffChunk[];
}

export interface DiffChunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface DiffLine {
  type: 'add' | 'delete' | 'normal';
  oldLineNumber?: number;
  newLineNumber?: number;
  content: string;
}

export interface ApprovalRequest {
  id: string;
  title: string;
  filePath: string; // Path to the file to be reviewed
  type: 'document' | 'action';
  status: 'pending' | 'approved' | 'rejected' | 'needs-revision';
  createdAt: string;
  respondedAt?: string;
  response?: string;
  annotations?: string;
  comments?: ApprovalComment[];
  /** What the decision replaced, for an undo. These were never sent to the agent. */
  commentsBefore?: ApprovalComment[];
  revisionHistory?: {
    version: number;
    content: string;
    timestamp: string;
    reason?: string;
  }[];
  metadata?: Record<string, unknown>;
  withoutDocument?: boolean;
  documentVersion?: string;
  category: 'spec' | 'steering';
  categoryName: string; // spec or steering document name
}

const READ_ATTEMPTS = 4;
/** Documents that people write are far smaller */
const MAX_LISTED_SIZE = 2 * 1024 * 1024;

interface ListedVersion {
  version: string | null;
  /** Why there is no version */
  unknown?: 'too-large' | 'unreadable';
}

/** Settings of AI tools that can hold API keys. On Windows, a name with ::$DATA at the end opens the same file. */
const TOOL_SETTINGS = /(^|[\\/])(\.cursor[\\/]mcp|\.vscode[\\/]mcp|\.claude[\\/]settings\.local)\.json(:|$)/i;

const isSecretName = (path: string) => basename(path).startsWith('.') || TOOL_SETTINGS.test(normalize(path));

/** Secrets and settings of tools are often in such files, and everybody who may read the dashboard sees a review. */
function isKeptOut(path: string): boolean {
  return isSecretName(path) || path.toLowerCase().split(/[\\/]/).includes('.git');
}

export class ApprovalStorage extends EventEmitter<{ 'approval-change': [] }> {
  public projectPath: string; // Workflow root path (.spec-workflow location)
  public originalProjectPath: string; // Original workflow root path for display/registry
  public fileResolutionPath: string; // Base path for resolving approval filePath artifacts
  private approvalsDir: string;
  private bases: string[]; // Every read and write must stay inside these, workspace first
  private readonly watch: FolderWatch;
  private readonly listedVersions = new Map<string, { state: string; version: Promise<string> }>();
  private pendingEmit: NodeJS.Timeout | null = null;
  private readonly DEBOUNCE_MS = 200;

  constructor(
    translatedPath: string,
    options: {
      originalPath?: string;
      fileResolutionPath?: string;
    } = {}
  ) {
    super();

    // Validate project path
    if (!translatedPath || translatedPath.trim() === '') {
      throw new Error('Project path cannot be empty');
    }

    // Resolve to absolute path (already translated by caller)
    const resolvedPath = resolve(translatedPath);

    // Prevent root directory usage which causes permission errors
    if (resolvedPath === '/' || resolvedPath === '\\' || resolvedPath.match(/^[A-Z]:\\?$/i)) {
      throw new Error(`Invalid project path: ${resolvedPath}. Cannot use root directory for spec workflow.`);
    }

    this.projectPath = resolvedPath;
    // Store original path for display/registry (fall back to translated if not provided)
    this.originalProjectPath = resolve(options.originalPath ?? translatedPath);
    // Relative approval file paths are resolved against workspace path by default.
    // Falls back to workflow root path when files only exist in shared .spec-workflow root.
    this.fileResolutionPath = resolve(options.fileResolutionPath ?? translatedPath);
    this.approvalsDir = PathUtils.getApprovalsPath(resolvedPath);
    this.bases = [this.fileResolutionPath, ...PathUtils.getProjectBases(resolvedPath)];
    this.watch = new FolderWatch([this.approvalsDir], this.bases, '.json', () => this.scheduleApprovalChangeEmit());
  }

  /** Also call it later, for a folder that appeared or went away. Says whether it did. */
  start(): Promise<boolean> {
    return this.watch.update();
  }

  /**
   * Schedule a debounced approval-change event emission
   * Coalesces rapid changes to prevent event flooding
   */
  private scheduleApprovalChangeEmit(): void {
    if (this.pendingEmit) {
      clearTimeout(this.pendingEmit);
    }
    this.pendingEmit = setTimeout(() => {
      this.pendingEmit = null;
      this.emit('approval-change');
    }, this.DEBOUNCE_MS);
  }

  async stop(): Promise<void> {
    // Clear pending debounced emit
    if (this.pendingEmit) {
      clearTimeout(this.pendingEmit);
      this.pendingEmit = null;
    }

    await this.watch.close();

    // Clean up EventEmitter listeners
    this.removeAllListeners();
  }

  async createApproval(
    title: string,
    filePath: string,
    category: 'spec' | 'steering',
    categoryName: string,
    type: 'document' | 'action' = 'document',
    metadata?: Record<string, unknown>,
    record?: Recorder
  ): Promise<string> {
    // Security: validate filePath before storing
    if (isAbsolute(filePath)) {
      throw new Error('Security error: absolute paths are not allowed for filePath');
    }
    if (filePath.includes('..')) {
      throw new Error('Security error: path traversal (..) is not allowed in filePath');
    }

    PathUtils.validateSimplePathSegment(categoryName, 'categoryName');

    for (const path of this.getReviewPaths(filePath)) {
      // A request can be about a file that is not there yet, or that cannot be read now
      await this.resolveReviewed(path).catch(error => { if (error instanceof UserError) throw error; });
    }

    const id = this.generateId();
    const approval: ApprovalRequest = {
      id,
      title,
      filePath,
      type,
      status: 'pending',
      createdAt: new Date().toISOString(),
      metadata,
      category,
      categoryName
    };

    // Create category directory if it doesn't exist
    const categoryDir = PathUtils.safeJoin(this.approvalsDir, categoryName);
    await PathUtils.outsideAsMissing(PathUtils.ensureDirWithinBases(categoryDir, this.bases));

    await changeReviews(this.projectPath, () => this.saveRecorded(join(categoryDir, `${id}.json`), approval, record));

    // Capture initial snapshot
    try {
      await this.captureSnapshot(id, 'initial');
    } catch (error) {
      // Log error but don't fail the approval creation
      console.warn(`Failed to capture initial snapshot for approval ${id}:`, error);
    }

    return id;
  }

  async getApproval(id: string): Promise<ApprovalRequest | null> {
    try {
      const approvalPath = await this.findApprovalPath(id);
      return approvalPath ? await this.readApproval(approvalPath) : null;
    } catch {
      return null;
    }
  }

  private async readApproval(path: string): Promise<ApprovalRequest | null> {
    const realPath = await PathUtils.resolveRealPathWithinBases(path, this.bases);
    const approval: unknown = JSON.parse(await readProjectText(realPath));
    return isApprovalRecord(approval) && hasKnownStatus(approval.status) ? approval as ApprovalRequest : null;
  }

  private async writeJson(path: string, value: unknown): Promise<void> {
    const realPath = await PathUtils.resolveWritePathWithinBases(path, this.bases);
    await writeFileAtomic(realPath, JSON.stringify(value, null, 2));
  }

  /** Approvals are grouped in one folder per spec, plus one for steering documents */
  private async getCategoryDirs(): Promise<string[]> {
    const entries = await fs.readdir(this.approvalsDir, { withFileTypes: true }).catch(() => []);
    return entries.filter(entry => entry.isDirectory()).map(entry => join(this.approvalsDir, entry.name));
  }

  private async findApprovalPath(id: string): Promise<string | null> {
    PathUtils.validateSimplePathSegment(id, 'approval id');
    for (const dir of await this.getCategoryDirs()) {
      const approvalPath = join(dir, `${id}.json`);
      try {
        await PathUtils.outsideAsMissing(PathUtils.resolveRealPathWithinBases(approvalPath, this.bases));
        return approvalPath;
      } catch (error) {
        if (!hasCode(error, 'ENOENT')) throw error;
      }
    }
    return null;
  }

  private async findExisting(id: string): Promise<{ path: string; approval: ApprovalRequest }> {
    const path = await this.findApprovalPath(id);
    const approval = path && await this.readApproval(path);
    if (!approval) throw new UserError(`Approval ${id} not found`, 404);
    return { path, approval };
  }

  /** Changes one approval while nobody else can. What `change` returns updates the document versions, just before the approval is saved. */
  private changeApproval(id: string, change: (approval: ApprovalRequest) => Promise<void | (() => Promise<void>)>, record?: Recorder): Promise<ApprovalRequest> {
    return changeReviews(this.projectPath, async () => {
      for (let left = 5; ; left--) {
        const { path, approval } = await this.findExisting(id);
        const before = JSON.stringify(approval);
        const updateVersions = await change(approval);
        // To record it can take seconds, and older versions of the other programs do not wait. What they saved meanwhile is looked at again.
        const prepare = async () => {
          if (JSON.stringify(await this.readApproval(path).catch(() => null)) !== before) return false;
          // Whoever sees the decision finds the version of the document too
          await updateVersions?.();
          return true;
        };
        if (await this.saveRecorded(path, approval, record, prepare)) return approval;
        if (left === 0) throw new UserError('Another program keeps changing this review. Nothing was saved. Try again in a moment.', 504);
      }
    });
  }

  /** The record comes first: when that fails, nothing is saved, so nothing happens that nobody did. Says whether it was saved. */
  private async saveRecorded(path: string, approval: ApprovalRequest, record?: Recorder, prepare = async () => true): Promise<boolean> {
    const finish = record?.(approval);
    let saved = false;
    try {
      if (await prepare()) {
        await this.writeJson(path, approval);
        saved = true;
      }
      return saved;
    } finally {
      finish?.(saved);
    }
  }

  /**
   * Records a decision. Nothing changes when there is one already. `version` names the text the person has read.
   * When the document is another one by now, nothing changes either. The snapshot is made from the text that was checked, not from a second look at the file.
   */
  async updateApproval(
    id: string,
    status: 'approved' | 'rejected' | 'needs-revision',
    response?: string,
    annotations?: string,
    comments?: ApprovalComment[],
    version?: string,
    record?: Recorder
  ): Promise<ApprovalRequest> {
    return this.changeApproval(id, async approval => {
      assertPending(approval);
      const document = await this.readForDecision(approval, status, version);
      const undecided = { ...approval };
      // So that the status rests on the text, also without a snapshot
      approval.documentVersion = document?.version;
      approval.withoutDocument = !document && status === 'approved' ? true : undefined;
      approval.status = status;
      approval.response = response;
      approval.annotations = annotations;
      approval.respondedAt = new Date().toISOString();
      approval.commentsBefore = approval.comments ?? [];
      if (comments) approval.comments = comments;
      return async () => {
        try {
          if (status === 'rejected') await this.revokeSnapshots(undecided);
          else await this.takeSnapshot(undecided, status === 'approved' ? 'approved' : 'revision_requested', document);
        } catch (error) {
          console.warn(`Failed to record the snapshot for approval ${id}:`, error);
        }
      };
    }, record);
  }

  /** Changes the comments of a review that is not decided yet. Another window may have added some in the meantime. */
  async changeComments(id: string, change: (current: ApprovalComment[]) => ApprovalComment[]): Promise<void> {
    await this.changeApproval(id, async approval => {
      assertPending(approval);
      approval.comments = change(approval.comments ?? []);
    });
  }

  /** The text a decision is about. Fails when that is not the one the person has read, or nobody can tell. */
  private async readForDecision(approval: ApprovalRequest, status: ApprovalRequest['status'], version?: string): Promise<DocumentFile | null> {
    const document = await this.readApprovalFile(approval.filePath).catch(error => {
      // A rejection is about the request, so it is always possible. Everything else needs the text.
      if (status === 'rejected' && error instanceof UserError) return null;
      throw error;
    });
    if (document && version !== undefined && document.version !== version) {
      throw new UserError('The document changed after you read it', 409);
    }
    // An empty version says that there was no document in the first place
    if (!document && version && status !== 'rejected') {
      throw new UserError('The document is missing. Nothing was recorded.', 410);
    }
    return document;
  }

  /** Takes back the decision that was made at `respondedAt`, and no other one. Comments from before it are there again. */
  async revertToPending(id: string, respondedAt: string, record?: Recorder): Promise<ApprovalRequest> {
    return this.changeApproval(id, async approval => {
      if (approval.status === 'pending' || approval.respondedAt !== respondedAt) {
        throw new UserError('This review has changed since then', approval.status === 'pending' ? 412 : 409);
      }
      approval.status = 'pending';
      delete approval.response;
      delete approval.respondedAt;
      delete approval.annotations;
      approval.comments = approval.commentsBefore ?? approval.comments;
      delete approval.commentsBefore;
      delete approval.withoutDocument;
      delete approval.documentVersion;
      return () => this.revokeSnapshots(approval, id);
    }, record);
  }

  /**
   * With the version of each document, so that a decision from a list can name what it is about. It is empty
   * when there is no document, and null when it is unknown. Then only a rejection is possible from the list.
   */
  async getAllPendingApprovals(): Promise<(ApprovalRequest & ListedVersion)[]> {
    const pending = (await this.getAllApprovals()).filter(approval => approval.status === 'pending');
    // One after another: many large documents at once would fill the memory
    const versions = new Map<string, ListedVersion>();
    for (const { filePath } of pending) {
      if (!versions.has(filePath)) versions.set(filePath, await this.getListedVersion(filePath));
    }
    return pending.map(approval => ({ ...approval, ...versions.get(approval.filePath)! }));
  }

  /** Reads a document only when it changed since the last list, because every change sends the list again. */
  private async getListedVersion(filePath: string): Promise<ListedVersion> {
    for (const candidate of this.getReviewPaths(filePath)) {
      try {
        const realPath = await this.resolveReviewed(candidate);
        const stats = await fs.stat(realPath);
        if (!stats.isFile()) continue;
        if (stats.size > MAX_LISTED_SIZE) return { version: null, unknown: 'too-large' };
        const state = [stats.size, stats.mtimeMs, stats.ctimeMs, stats.ino].join();
        let known = this.listedVersions.get(realPath);
        if (known?.state !== state) {
          // Stored before it is read, so that lists at the same time share the work
          known = { state, version: readDocumentFile(realPath).then(({ version }) => version) };
          this.listedVersions.set(realPath, known);
          known.version.catch(() => this.listedVersions.delete(realPath));
        }
        return { version: await known.version };
      } catch (error) {
        if (!hasCode(error, 'ENOENT', 'ENOTDIR')) return { version: null, unknown: 'unreadable' };
      }
    }
    return { version: '' };
  }

  /** Newest first. Files that are not a valid approval are left out. */
  async getAllApprovals(): Promise<ApprovalRequest[]> {
    const approvals: ApprovalRequest[] = [];
    for (const dir of await this.getCategoryDirs()) {
      for (const file of await fs.readdir(dir).catch(() => [])) {
        if (!file.endsWith('.json')) continue;
        const approval = await this.readApproval(join(dir, file)).catch(() => null);
        if (approval) approvals.push(approval);
      }
    }
    return approvals.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * For an agent that is done with a review. Returns the review, and null when there is none. One that is pending stays,
   * also when somebody has just taken the decision back. The versions stay too, because they belong to the document.
   */
  deleteDecided(id: string): Promise<ApprovalRequest | null> {
    return changeReviews(this.projectPath, async () => {
      const approval = await this.getApproval(id);
      if (approval && approval.status !== 'pending') await fs.unlink((await this.findApprovalPath(id))!);
      return approval;
    });
  }

  /** Counts from the decision, so that an agent still finds the answer to an old request. Returns how many were deleted. */
  deleteDecidedBefore(cutoff: number): Promise<number> {
    return changeReviews(this.projectPath, async () => {
      let deleted = 0;
      for (const dir of await this.getCategoryDirs()) {
        for (const file of (await fs.readdir(dir).catch(() => [])).filter(name => name.endsWith('.json'))) {
          const approval = await this.readApproval(join(dir, file)).catch(() => null);
          if (!approval || !['approved', 'rejected', 'needs-revision'].includes(approval.status)) continue;
          if (!(Date.parse(approval.respondedAt ?? approval.createdAt) < cutoff)) continue;
          await fs.rm(join(dir, file), { force: true });
          deleted++;
        }
      }
      return deleted;
    });
  }

  // Snapshot Management Methods

  async captureSnapshot(approvalId: string, trigger: DocumentSnapshot['trigger']): Promise<void> {
    await changeReviews(this.projectPath, async () => {
      const { approval } = await this.findExisting(approvalId);
      await this.takeSnapshot(approval, trigger, await this.readApprovalFile(approval.filePath));
    });
  }

  private getSnapshotsDir(approval: ApprovalRequest): string {
    const categoryName = approval.categoryName || 'default';
    PathUtils.validateSimplePathSegment(categoryName, 'categoryName');
    return join(PathUtils.safeJoin(this.approvalsDir, categoryName), '.snapshots', basename(approval.filePath));
  }

  /** Marks earlier approvals of the document, or only the given one, as no longer valid */
  private async revokeSnapshots(approval: ApprovalRequest, approvalId?: string): Promise<void> {
    const metadataPath = join(this.getSnapshotsDir(approval), 'metadata.json');
    const metadata = await readSnapshotMetadata(metadataPath, this.bases).catch(() => null);
    const affected = metadata?.snapshots.filter(snapshot => 
      snapshot.trigger === 'approved' && (approvalId === undefined || snapshot.approvalId === approvalId)) ?? [];
    if (affected.length === 0) return;
    for (const snapshot of affected) snapshot.revoked = true;
    await this.writeJson(metadataPath, metadata);
  }

  private async takeSnapshot(
    approval: ApprovalRequest,
    trigger: DocumentSnapshot['trigger'],
    document: DocumentFile | null
  ): Promise<void> {
    if (!document) throw new UserError(`File not found in project: ${approval.filePath}`, 404);
    const { content, modifiedAt } = document;
    const snapshotsDir = await PathUtils.ensureDirWithinBases(this.getSnapshotsDir(approval), this.bases);

    // Load or create metadata
    const metadataPath = join(snapshotsDir, 'metadata.json');
    let metadata: FileSnapshotMetadata;

    try {
      metadata = await readSnapshotMetadata(metadataPath, this.bases);
    } catch {
      metadata = {
        filePath: approval.filePath,
        currentVersion: 0,
        snapshots: []
      };
    }

    // Check for duplicate initial snapshots
    if (trigger === 'initial') {
      const existingInitial = metadata.snapshots.find(s => s.trigger === 'initial');
      if (existingInitial) {
        console.error(`Initial snapshot already exists for ${approval.filePath}, skipping creation`);
        return;
      }
    }

    // Create new snapshot
    const version = metadata.currentVersion + 1;
    const snapshotId = `snapshot-${version.toString().padStart(3, '0')}`;
    const timestamp = new Date().toISOString();

    const snapshot: DocumentSnapshot = {
      id: this.generateSnapshotId(),
      approvalId: approval.id,
      approvalTitle: approval.title,
      version,
      timestamp,
      trigger,
      status: approval.status,
      content,
      fileStats: {
        size: Buffer.byteLength(content),
        lines: content.split('\n').length,
        lastModified: modifiedAt.toISOString()
      },
      comments: approval.comments || [],
      annotations: approval.annotations || undefined
    };

    // Write snapshot to disk
    await this.writeJson(join(snapshotsDir, `${snapshotId}.json`), snapshot);

    // Update metadata
    metadata.currentVersion = version;
    metadata.snapshots.push({
      version,
      filename: `${snapshotId}.json`,
      timestamp,
      trigger,
      approvalId: approval.id,
      approvalTitle: approval.title
    });

    await this.writeJson(metadataPath, metadata);
  }

  async getSnapshots(approvalId: string): Promise<DocumentSnapshot[]> {
    const approval = await this.getApproval(approvalId);
    if (!approval || isKeptOut(approval.filePath)) return [];

    // Snapshots belong to the document, not to one approval
    try {
      const snapshotsDir = this.getSnapshotsDir(approval);
      const metadata = await readSnapshotMetadata(join(snapshotsDir, 'metadata.json'), this.bases);
      // Another file with the same name has its versions in the same place
      if (isKeptOut(metadata.filePath)) return [];
      const snapshots: DocumentSnapshot[] = [];

      for (const snapMeta of metadata.snapshots) {
        try {
          const snapPath = await PathUtils.resolveRealPathWithinBases(join(snapshotsDir, snapMeta.filename), this.bases);
          const snapshot: unknown = JSON.parse(await readProjectText(snapPath));
          if (isSnapshot(snapshot)) snapshots.push(snapshot);
        } catch (error) {
          console.error(`Skipping the version ${snapMeta.filename} of ${approval.filePath}:`, error);
        }
      }

      return snapshots.sort((a, b) => a.version - b.version);
    } catch {
      return [];
    }
  }

  async getSnapshot(approvalId: string, version: number): Promise<DocumentSnapshot | null> {
    const snapshots = await this.getSnapshots(approvalId);
    return snapshots.find(s => s.version === version) || null;
  }

  /**
   * Read the file under review. Older approvals may hold an absolute path or a path relative
   * to .spec-workflow. Both still work, but only for files inside the project.
   * Returns null when there is no such file, and fails when there is one that cannot be read.
   */
  async readApprovalFile(filePath: string): Promise<DocumentFile & { filePath: string } | null> {
    for (const candidate of this.getReviewPaths(filePath)) {
      const document = await this.readCandidate(candidate);
      if (document) return { ...document, filePath: candidate };
    }
    return null;
  }

  /** The places a reviewed file can be in, workspace first */
  private getReviewPaths(filePath: string): Set<string> {
    return new Set(isAbsolute(filePath) ? [filePath] : this.bases.map(base => resolve(base, filePath)));
  }

  private async resolveReviewed(path: string): Promise<string> {
    const realPath = await PathUtils.outsideAsMissing(PathUtils.resolveRealPathWithinBases(path, this.bases));
    const realBases = await Promise.all(this.bases.map(base => fs.realpath(base).catch(() => base)));
    // Only the part inside the project counts: a worktree can itself be in the .git folder of its repository
    const inside = realBases.map(base => relative(base, realPath)).filter(part => !part.startsWith('..') && !isAbsolute(part));
    if ([path, realPath].some(isSecretName) || inside.every(isKeptOut)) {
      throw new UserError('This file cannot be reviewed, because its name starts with a dot, it is in a .git folder, or it is a settings file of an AI tool that can hold API keys.', 415);
    }
    return realPath;
  }

  private async readCandidate(path: string): Promise<DocumentFile | null> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await readDocumentFile(await this.resolveReviewed(path));
      } catch (error) {
        if (error instanceof UserError) throw error;
        if (hasCode(error, 'ENOENT', 'ENOTDIR')) return null;
        // On Windows, a file that is being written is locked for a moment
        if (attempt === READ_ATTEMPTS || !hasCode(error, 'EBUSY', 'EPERM', 'EACCES')) {
          console.error(`Cannot read ${path}:`, error);
          throw new UserError('The document cannot be read right now', 423);
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
  }

  async getCurrentFileContent(approvalId: string): Promise<string | null> {
    const approval = await this.getApproval(approvalId);
    return approval && ((await this.readApprovalFile(approval.filePath))?.content ?? null);
  }

  async compareSnapshots(approvalId: string, fromVersion: number, toVersion: number | 'current'): Promise<DiffResult> {
    let fromContent: string;
    let toContent: string;

    if (fromVersion === 0) {
      fromContent = '';
    } else {
      const fromSnapshot = await this.getSnapshot(approvalId, fromVersion);
      if (!fromSnapshot) {
        throw new UserError(`Snapshot version ${fromVersion} not found`, 404);
      }
      fromContent = fromSnapshot.content;
    }

    if (toVersion === 'current') {
      const currentContent = await this.getCurrentFileContent(approvalId);
      if (currentContent === null) {
        throw new UserError(`Could not read the current file of approval ${approvalId}`, 404);
      }
      toContent = currentContent;
    } else {
      const toSnapshot = await this.getSnapshot(approvalId, toVersion);
      if (!toSnapshot) {
        throw new UserError(`Snapshot version ${toVersion} not found`, 404);
      }
      toContent = toSnapshot.content;
    }

    const changes: Change[] = diffLines(fromContent, toContent);

    const resultLines: DiffLine[] = [];
    let additions = 0;
    let deletions = 0;
    let oldLineNum = 1;
    let newLineNum = 1;

    for (const change of changes) {
      // Split the change value into lines, handling the trailing newline properly
      const lines = change.value.split('\n');
      // Remove the last empty element if the value ended with a newline
      if (lines.length > 0 && lines[lines.length - 1] === '') {
        lines.pop();
      }

      for (const line of lines) {
        if (change.added) {
          additions++;
          resultLines.push({
            type: 'add',
            newLineNumber: newLineNum++,
            content: line
          });
        } else if (change.removed) {
          deletions++;
          resultLines.push({
            type: 'delete',
            oldLineNumber: oldLineNum++,
            content: line
          });
        } else {
          // Unchanged line
          resultLines.push({
            type: 'normal',
            oldLineNumber: oldLineNum++,
            newLineNumber: newLineNum++,
            content: line
          });
        }
      }
    }

    // Count actual lines processed (matching the diff loop's handling of trailing newlines)
    // We use the line number counters which were incremented for each actual line processed
    const fromLineCount = oldLineNum - 1;
    const toLineCount = newLineNum - 1;

    return {
      additions,
      deletions,
      // changes represents in-place modifications; diffLines only produces additions/deletions
      // so changes is always 0 (the frontend calculates totalChanges = additions + deletions + changes)
      changes: 0,
      chunks: [{
        oldStart: 1,
        oldLines: fromLineCount,
        newStart: 1,
        newLines: toLineCount,
        lines: resultLines
      }]
    };
  }

  private generateSnapshotId(): string {
    return `snapshot_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }

  private generateId(): string {
    return `approval_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }
}
