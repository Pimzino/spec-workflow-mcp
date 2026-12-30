import type { Status } from '../ui/StatusBadge';
import type { ImplementationLogEntry } from '../types';

export type DocName = 'requirements' | 'design' | 'tasks';

export interface Phase {
  exists: boolean;
  lastModified?: string;
  /** Older servers do not send it. */
  status?: Extract<Status, 'missing' | 'draft' | 'in-review' | 'changes-requested' | 'approved'>;
}

export interface SpecSummary {
  name: string;
  displayName: string;
  createdAt?: string;
  lastModified?: string;
  status?: string;
  taskProgress?: { total: number; completed: number; pending?: number };
  phases?: Partial<Record<DocName | 'implementation', Phase>>;
}

export interface Approval {
  id: string;
  title: string;
  status: 'pending' | 'approved' | 'rejected' | 'needs-revision';
  type?: string;
  filePath?: string;
  content?: string;
  createdAt?: string;
  category?: 'spec' | 'steering';
  categoryName?: string;
}

export interface SteeringStatus {
  exists: boolean;
  documents: Record<'product' | 'tech' | 'structure', boolean>;
  lastModified?: string;
}

export interface ProjectInfo {
  projectName: string;
  projectPath?: string;
  steering?: SteeringStatus;
  version?: string;
  latestVersion?: string | null;
}

export interface ReviewComment {
  id: string;
  type: 'general' | 'selection';
  comment: string;
  timestamp: string;
  selectedText?: string;
  startOffset?: number;
  endOffset?: number;
  highlightColor?: { bg: string; border: string; name: string };
}

export interface DocumentSnapshot {
  id: string;
  approvalId: string;
  approvalTitle: string;
  version: number;
  timestamp: string;
  trigger: 'initial' | 'revision_requested' | 'approved' | 'manual';
  status: Approval['status'];
  content: string;
  comments?: ReviewComment[];
}

export interface DiffLine {
  type: 'add' | 'delete' | 'normal';
  oldLineNumber?: number;
  newLineNumber?: number;
  content: string;
}

export interface DiffResult {
  additions: number;
  deletions: number;
  changes: number;
  chunks: { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: DiffLine[] }[];
}

export interface BatchApprovalResult {
  success: boolean;
  total: number;
  succeeded: string[];
  failed: { id: string; error: string }[];
}

export type TaskStatus = 'pending' | 'in-progress' | 'completed' | 'blocked';

export interface SpecTask {
  id: string;
  description: string;
  status: TaskStatus;
  isHeader?: boolean;
}

export interface TaskStatusEvent {
  specName: string;
  taskList: SpecTask[];
  summary: { total: number; completed: number };
  inProgress: string | null;
}

export type StoredDocument = { content: string; lastModified: string } | null;

export interface Result<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export type LogEntries = { entries: ImplementationLogEntry[] };
