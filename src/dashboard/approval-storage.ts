import { EventEmitter } from 'events';
import { promises as fs } from 'fs';
import { join, isAbsolute, resolve, basename } from 'path';
import chokidar from 'chokidar';
import { diffLines, Change } from 'diff';
import { PathUtils } from '../core/path-utils.js';

export interface ApprovalComment {
  type: 'selection' | 'general';
  selectedText?: string;
  comment: string;
  timestamp: string;
  lineNumber?: number;
  characterPosition?: number;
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

export interface SnapshotMetadata {
  approvalId: string;
  currentVersion: number;
  snapshots: {
    version: number;
    filename: string;
    timestamp: string;
    trigger: string;
  }[];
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
  }[];
}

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
  revisionHistory?: {
    version: number;
    content: string;
    timestamp: string;
    reason?: string;
  }[];
  metadata?: Record<string, any>;
  category: 'spec' | 'steering';
  categoryName: string; // spec or steering document name
}

export class ApprovalStorage extends EventEmitter {
  public projectPath: string; // Workflow root path (.spec-workflow location)
  public originalProjectPath: string; // Original workflow root path for display/registry
  public fileResolutionPath: string; // Base path for resolving approval filePath artifacts
  private approvalsDir: string;
  private bases: string[]; // Every read and write must stay inside these, workspace first
  private watcher?: chokidar.FSWatcher;
  private pendingEmit: NodeJS.Timeout | null = null;
  private readonly DEBOUNCE_MS = 500;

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
    if (resolvedPath === '/' || resolvedPath === '\\' || resolvedPath.match(/^[A-Z]:\\?$/)) {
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
  }

  async start(): Promise<void> {
    // Create the approvals directory (empty) so watcher can establish properly
    try {
      await PathUtils.ensureDirWithinBases(this.approvalsDir, this.bases);
    } catch (error) {
      // The rest of the project still works without approvals
      console.error(PathUtils.describeRefusedFolder(this.approvalsDir, error));
      return;
    }

    // Set up file watcher for approval directory and all subdirectories
    // This will catch new directories and files created dynamically
    this.watcher = chokidar.watch(`${this.approvalsDir}/**/*.json`, {
      ignoreInitial: false,
      persistent: true,
      ignorePermissionErrors: true
    });

    this.watcher.on('add', () => this.scheduleApprovalChangeEmit());
    this.watcher.on('change', () => this.scheduleApprovalChangeEmit());
    this.watcher.on('unlink', () => this.scheduleApprovalChangeEmit());

    // Add error handler to prevent watcher crashes
    this.watcher.on('error', (error) => {
      console.error('Approval watcher error:', error);
      // Don't propagate error to prevent system crash
    });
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

    if (this.watcher) {
      // Remove all listeners before closing to prevent memory leaks
      this.watcher.removeAllListeners();
      await this.watcher.close();
      this.watcher = undefined;
    }

    // Clean up EventEmitter listeners
    this.removeAllListeners();
  }

  /**
   * Candidate resolution order for relative approval file paths:
   * 1) Workspace/worktree base (fileResolutionPath)
   * 2) Shared workflow root (projectPath)
   */
  private getFilePathCandidates(filePath: string): string[] {
    // Security: reject absolute paths and path traversal
    if (isAbsolute(filePath)) {
      throw new Error('Security error: absolute paths are not allowed for filePath');
    }
    if (filePath.includes('..')) {
      throw new Error('Security error: path traversal (..) is not allowed in filePath');
    }

    const candidates = [
      PathUtils.safeJoin(this.fileResolutionPath, filePath),
      PathUtils.safeJoin(this.projectPath, filePath)
    ];

    // Verify resolved paths stay within allowed directories
    for (const candidate of candidates) {
      PathUtils.validatePathWithinBases(resolve(candidate), [
        resolve(this.fileResolutionPath),
        resolve(this.projectPath)
      ]);
    }

    return Array.from(new Set(candidates));
  }

  private async resolveExistingFilePath(filePath: string): Promise<string | null> {
    const candidates = this.getFilePathCandidates(filePath);
    for (const candidate of candidates) {
      try {
        return await PathUtils.resolveRealPathWithinBases(candidate, this.bases);
      } catch {
        // Try next candidate
      }
    }
    return null;
  }

  private async resolveFilePathForWrite(filePath: string): Promise<string> {
    // Security: reject absolute paths and path traversal
    if (isAbsolute(filePath)) {
      throw new Error('Security error: absolute paths are not allowed for filePath');
    }
    if (filePath.includes('..')) {
      throw new Error('Security error: path traversal (..) is not allowed in filePath');
    }

    const existingPath = await this.resolveExistingFilePath(filePath);
    if (existingPath) {
      return existingPath;
    }

    return PathUtils.resolveWritePathWithinBases(PathUtils.safeJoin(this.fileResolutionPath, filePath), this.bases);
  }

  async createApproval(
    title: string,
    filePath: string,
    category: 'spec' | 'steering',
    categoryName: string,
    type: 'document' | 'action' = 'document',
    metadata?: Record<string, any>
  ): Promise<string> {
    // Security: validate filePath before storing
    if (isAbsolute(filePath)) {
      throw new Error('Security error: absolute paths are not allowed for filePath');
    }
    if (filePath.includes('..')) {
      throw new Error('Security error: path traversal (..) is not allowed in filePath');
    }

    PathUtils.validateSimplePathSegment(categoryName, 'categoryName');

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
    await PathUtils.ensureDirWithinBases(categoryDir, this.bases);

    const approvalFilePath = join(categoryDir, `${id}.json`);
    await fs.writeFile(approvalFilePath, JSON.stringify(approval, null, 2), 'utf-8');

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
    // Search across all categories and names
    try {
      const approvalPath = await this.findApprovalPath(id);
      if (!approvalPath) return null;

      const content = await fs.readFile(approvalPath, 'utf-8');
      return JSON.parse(content) as ApprovalRequest;
    } catch {
      return null;
    }
  }

  private async findApprovalPath(id: string): Promise<string | null> {
    // Search in approvals directory directly (no 'specs' subfolder)
    try {
      const categoryNames = await fs.readdir(this.approvalsDir, { withFileTypes: true });
      for (const categoryName of categoryNames) {
        if (categoryName.isDirectory()) {
          let categoryPath: string;
          try {
            PathUtils.validateSimplePathSegment(categoryName.name, 'categoryName');
            categoryPath = PathUtils.safeJoin(this.approvalsDir, categoryName.name);
          } catch {
            // Skip entries that fail path validation (e.g. malicious symlinks)
            continue;
          }
          const approvalPath = join(categoryPath, `${id}.json`);
          try {
            await PathUtils.resolveRealPathWithinBases(approvalPath, this.bases);
            return approvalPath;
          } catch {
            // File doesn't exist in this location, continue searching
          }
        }
      }
    } catch {
      // Approvals directory doesn't exist
    }

    return null;
  }

  async updateApproval(
    id: string,
    status: 'approved' | 'rejected' | 'needs-revision',
    response: string,
    annotations?: string,
    comments?: ApprovalComment[]
  ): Promise<void> {
    const approval = await this.getApproval(id);
    if (!approval) {
      throw new Error(`Approval ${id} not found`);
    }

    // Capture snapshot before status change for certain transitions
    if (status === 'needs-revision') {
      try {
        await this.captureSnapshot(id, 'revision_requested');
      } catch (error) {
        console.warn(`Failed to capture revision snapshot for approval ${id}:`, error);
      }
    } else if (status === 'approved') {
      try {
        await this.captureSnapshot(id, 'approved');
      } catch (error) {
        console.warn(`Failed to capture approval snapshot for approval ${id}:`, error);
      }
    }

    approval.status = status;
    approval.response = response;
    approval.annotations = annotations;
    approval.respondedAt = new Date().toISOString();

    if (comments) {
      approval.comments = comments;
    }

    const filePath = await this.findApprovalPath(id);
    if (!filePath) {
      throw new Error(`Approval ${id} file not found`);
    }
    await fs.writeFile(filePath, JSON.stringify(approval, null, 2), 'utf-8');
  }

  /**
   * Revert an approval back to pending status, clearing response and timestamp
   * Used for undo operations after batch approvals/rejections
   */
  async revertToPending(id: string): Promise<void> {
    const approval = await this.getApproval(id);
    if (!approval) {
      throw new Error(`Approval ${id} not found`);
    }

    // Revert to pending state
    approval.status = 'pending';

    // Clear response fields
    delete approval.response;
    delete approval.respondedAt;
    delete approval.annotations;
    delete approval.comments;

    const filePath = await this.findApprovalPath(id);
    if (!filePath) {
      throw new Error(`Approval ${id} file not found`);
    }
    await fs.writeFile(filePath, JSON.stringify(approval, null, 2), 'utf-8');
  }

  async createRevision(
    originalId: string,
    newContent: string,
    reason?: string
  ): Promise<string> {
    const originalApproval = await this.getApproval(originalId);
    if (!originalApproval) {
      throw new Error(`Original approval ${originalId} not found`);
    }

    if (!originalApproval.filePath) {
      throw new Error(`Approval ${originalId} has no file path for revision`);
    }

    // Resolve target file path (workspace first, workflow root fallback)
    const existingFilePath = await this.resolveExistingFilePath(originalApproval.filePath);
    const filePath = existingFilePath || await this.resolveFilePathForWrite(originalApproval.filePath);

    let currentContent = '';
    try {
      currentContent = await fs.readFile(filePath, 'utf-8');
    } catch (error) {
      // Could not read file for revision history
    }

    // Add to revision history
    if (!originalApproval.revisionHistory) {
      originalApproval.revisionHistory = [];
    }

    const version = (originalApproval.revisionHistory.length || 0) + 1;
    originalApproval.revisionHistory.push({
      version: version - 1,
      content: currentContent,
      timestamp: originalApproval.respondedAt || originalApproval.createdAt,
      reason: reason
    });

    // Write the new content to the file
    await fs.writeFile(filePath, newContent, 'utf-8');

    // Reset approval status for re-review
    originalApproval.status = 'pending';
    originalApproval.response = undefined;
    originalApproval.annotations = undefined;
    originalApproval.comments = undefined;
    originalApproval.respondedAt = undefined;

    const approvalFilePath = await this.findApprovalPath(originalId);
    if (!approvalFilePath) {
      throw new Error(`Approval ${originalId} file not found`);
    }
    await fs.writeFile(approvalFilePath, JSON.stringify(originalApproval, null, 2), 'utf-8');

    return originalId;
  }

  async getAllPendingApprovals(): Promise<ApprovalRequest[]> {
    const allApprovals = await this.getAllApprovals();
    return allApprovals.filter(approval =>
      approval.status === 'pending'
    );
  }

  async getAllApprovals(): Promise<ApprovalRequest[]> {
    try {
      const approvals: ApprovalRequest[] = [];

      try {
        const categoryNames = await fs.readdir(this.approvalsDir, { withFileTypes: true });
        for (const categoryName of categoryNames) {
          if (categoryName.isDirectory()) {
            let categoryPath: string;
            try {
              PathUtils.validateSimplePathSegment(categoryName.name, 'categoryName');
              categoryPath = PathUtils.safeJoin(this.approvalsDir, categoryName.name);
            } catch {
              // Skip entries that fail path validation (e.g. malicious symlinks)
              continue;
            }
            try {
              const approvalFiles = await fs.readdir(categoryPath);
              for (const file of approvalFiles) {
                if (file.endsWith('.json')) {
                  try {
                    const realPath = await PathUtils.resolveRealPathWithinBases(join(categoryPath, file), this.bases);
                    const content = await fs.readFile(realPath, 'utf-8');
                    const approval = JSON.parse(content) as ApprovalRequest;
                    approvals.push(approval);
                  } catch (error) {
                    // Error reading approval file
                  }
                }
              }
            } catch (error) {
              // Error reading category directory
            }
          }
        }
      } catch {
        // Approvals directory doesn't exist
      }

      // Sort by creation date (newest first)
      return approvals.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch {
      return [];
    }
  }

  async deleteApproval(id: string): Promise<boolean> {
    try {
      const approvalPath = await this.findApprovalPath(id);
      if (!approvalPath) return false;

      // Delete the approval file
      await fs.unlink(approvalPath);

      // NOTE: We DO NOT delete snapshots since they are now shared across approvals for the same file
      // Snapshots are stored in .snapshots/{filename}/ and should persist across approval cycles

      return true;
    } catch {
      return false;
    }
  }

  async cleanupOldApprovals(maxAgeDays: number = 7): Promise<void> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - maxAgeDays);

    try {
      const files = await fs.readdir(this.approvalsDir);

      for (const file of files) {
        if (file.endsWith('.json')) {
          try {
            const content = await fs.readFile(join(this.approvalsDir, file), 'utf-8');
            const approval = JSON.parse(content) as ApprovalRequest;

            const createdAt = new Date(approval.createdAt);
            if (createdAt < cutoffDate && approval.status !== 'pending') {
              await fs.unlink(join(this.approvalsDir, file));
            }
          } catch (error) {
            // Error processing approval file
          }
        }
      }
    } catch (error) {
      // Error cleaning up old approvals
    }
  }

  // Snapshot Management Methods

  async captureSnapshot(approvalId: string, trigger: 'initial' | 'revision_requested' | 'approved' | 'manual'): Promise<void> {
    const approval = await this.getApproval(approvalId);
    if (!approval || !approval.filePath) {
      throw new Error(`Approval ${approvalId} not found or has no file path`);
    }

    // Read current file content (workspace first, workflow root fallback)
    const filePath = await this.resolveExistingFilePath(approval.filePath);
    if (!filePath) {
      throw new Error(`Failed to read file for snapshot: file does not exist for ${approval.filePath}`);
    }

    let content: string;
    let stats: any;

    try {
      content = await fs.readFile(filePath, 'utf-8');
      stats = await fs.stat(filePath);
    } catch (error) {
      throw new Error(`Failed to read file for snapshot: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Create file-based snapshots directory
    const categoryName = approval.categoryName || 'default';
    PathUtils.validateSimplePathSegment(categoryName, 'categoryName');
    const categoryDir = PathUtils.safeJoin(this.approvalsDir, categoryName);
    const snapshotsDir = await PathUtils.ensureDirWithinBases(
      join(categoryDir, '.snapshots', basename(approval.filePath)),
      this.bases
    );

    // Load or create metadata
    const metadataPath = join(snapshotsDir, 'metadata.json');
    let metadata: FileSnapshotMetadata;

    try {
      metadata = await this.readSnapshotMetadata(metadataPath);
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
      approvalId,
      approvalTitle: approval.title,
      version,
      timestamp,
      trigger,
      status: approval.status,
      content,
      fileStats: {
        size: stats.size,
        lines: content.split('\n').length,
        lastModified: stats.mtime.toISOString()
      },
      comments: approval.comments || [],
      annotations: approval.annotations || undefined
    };

    // Write snapshot to disk
    const snapshotPath = join(snapshotsDir, `${snapshotId}.json`);
    await PathUtils.resolveWritePathWithinBases(snapshotPath, this.bases);
    await fs.writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), 'utf-8');

    // Update metadata
    metadata.currentVersion = version;
    metadata.snapshots.push({
      version,
      filename: `${snapshotId}.json`,
      timestamp,
      trigger,
      approvalId,
      approvalTitle: approval.title
    });

    await PathUtils.resolveWritePathWithinBases(metadataPath, this.bases);
    await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
  }

  /** Metadata lives in the repository, so it can come from anybody. Its values end up in file names. */
  private async readSnapshotMetadata(metadataPath: string): Promise<FileSnapshotMetadata> {
    const realPath = await PathUtils.resolveRealPathWithinBases(metadataPath, this.bases);
    const metadata = JSON.parse(await fs.readFile(realPath, 'utf-8')) as FileSnapshotMetadata;
    const valid =
      Number.isSafeInteger(metadata.currentVersion) &&
      metadata.currentVersion >= 0 &&
      Array.isArray(metadata.snapshots) &&
      metadata.snapshots.every(snapshot => /^snapshot-\d+\.json$/.test(snapshot?.filename));
    if (!valid) throw new Error(`Invalid snapshot metadata: ${metadataPath}`);
    return metadata;
  }

  async getSnapshots(approvalId: string): Promise<DocumentSnapshot[]> {
    const approval = await this.getApproval(approvalId);
    if (!approval || !approval.filePath) return [];

    // Get snapshots based on file path, not approval ID
    const categoryName = approval.categoryName || 'default';
    PathUtils.validateSimplePathSegment(categoryName, 'categoryName');
    const categoryDir = PathUtils.safeJoin(this.approvalsDir, categoryName);
    const snapshotsDir = join(categoryDir, '.snapshots', basename(approval.filePath));
    const metadataPath = join(snapshotsDir, 'metadata.json');

    try {
      const metadata = await this.readSnapshotMetadata(metadataPath);
      const snapshots: DocumentSnapshot[] = [];

      for (const snapMeta of metadata.snapshots) {
        const snapPath = await PathUtils.resolveRealPathWithinBases(join(snapshotsDir, snapMeta.filename), this.bases);
        const snapshotContent = await fs.readFile(snapPath, 'utf-8');
        const snapshot: DocumentSnapshot = JSON.parse(snapshotContent);
        snapshots.push(snapshot);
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
   */
  async readApprovalFile(filePath: string): Promise<{ content: string; filePath: string } | null> {
    const candidates = isAbsolute(filePath)
      ? [filePath]
      : this.bases.map(base => resolve(base, filePath));

    for (const candidate of new Set(candidates)) {
      try {
        const realPath = await PathUtils.resolveRealPathWithinBases(candidate, this.bases);
        return { content: await fs.readFile(realPath, 'utf-8'), filePath: candidate };
      } catch {
        // Try next candidate
      }
    }
    return null;
  }

  async getCurrentFileContent(approvalId: string): Promise<string | null> {
    const approval = await this.getApproval(approvalId);
    if (!approval || !approval.filePath) return null;

    const filePath = await this.resolveExistingFilePath(approval.filePath);
    if (!filePath) {
      return null;
    }

    try {
      return await fs.readFile(filePath, 'utf-8');
    } catch {
      return null;
    }
  }

  async compareSnapshots(approvalId: string, fromVersion: number, toVersion: number | 'current'): Promise<DiffResult> {
    let fromContent: string;
    let toContent: string;

    if (fromVersion === 0) {
      fromContent = '';
    } else {
      const fromSnapshot = await this.getSnapshot(approvalId, fromVersion);
      if (!fromSnapshot) {
        throw new Error(`Snapshot version ${fromVersion} not found`);
      }
      fromContent = fromSnapshot.content;
    }

    if (toVersion === 'current') {
      const currentContent = await this.getCurrentFileContent(approvalId);
      if (currentContent === null) {
        throw new Error(`Could not read current file content for approval ${approvalId}`);
      }
      toContent = currentContent;
    } else {
      const toSnapshot = await this.getSnapshot(approvalId, toVersion);
      if (!toSnapshot) {
        throw new Error(`Snapshot version ${toVersion} not found`);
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
    return `snapshot_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private generateId(): string {
    return `approval_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
