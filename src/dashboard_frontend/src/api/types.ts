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
  taskProgress?: { total: number; completed: number; pending?: number; inProgress?: number; blocked?: number };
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
  /** Names the text of the document when the list was sent. Empty without a document, null when it is unknown. */
  version?: string | null;
  unknown?: 'too-large' | 'unreadable';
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

/** When each review was decided, by its ID. That names the decision for an undo. */
export type Decisions = Record<string, string>;

export interface BatchApprovalResult {
  success: boolean;
  total: number;
  succeeded: string[];
  failed: { id: string; error: string; reason?: 'gone' | 'changed' | 'missing' | 'open' | 'decided' | 'unreadable' | 'unknown' | 'unrecorded' }[];
}

export type TaskStatus = 'pending' | 'in-progress' | 'completed' | 'blocked';

export interface SpecTask {
  id: string;
  description: string;
  status: TaskStatus;
  isHeader?: boolean;
  blockedReason?: string;
  files?: string[];
  requirements?: string[];
  leverage?: string;
  purposes?: string[];
  implementationDetails?: string[];
  prompt?: string;
  promptStructured?: { key: string; value: string }[];
}

/** One task in the list of all tasks of a project. */
export interface ProjectTask {
  specName: string;
  id: string;
  description: string;
  status: TaskStatus;
  blockedReason?: string;
  files?: string[];
}

interface ReviewEvent {
  approvalId: string;
  title: string;
  specName?: string;
  /** Only with accounts. Null when nobody knows. */
  who?: { person: string; agent: string | null } | null;
  /** An agent has deleted the review after use. */
  gone?: boolean;
}

export type ActivityEvent = { at: string } & (
  | { type: 'document-changed'; specName: string; document: DocName }
  | (ReviewEvent & { type: 'review-requested'; pending: boolean })
  | (ReviewEvent & { type: 'review-decided'; status: Approval['status'] | 'undone' })
  | { type: 'task-logged'; logId: string; specName: string; taskId: string; summary: string; linesAdded: number; linesRemoved: number; files: number; discoveries: number; newDiscoveries: number; planChanges: number }
);

export interface ProjectSummary {
  projectId: string;
  specs: number;
  pendingReviews: number;
  lastActivity: string | null;
}

export interface TaskStatusEvent {
  specName: string;
  taskList: SpecTask[];
  summary: { total: number; completed: number };
  inProgress: string | null;
}

/** `version` is made from the content. Two changes can carry the same time, so only the version tells them apart. */
export interface DocumentState {
  lastModified: string;
  version: string;
}
export type DocumentVersion = { content: string } & DocumentState;
/** Null when there is no such file. */
export type StoredDocument = DocumentVersion | null | 'unreadable';

export interface Result<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export interface Activity {
  total: number;
  /** Discoveries without a decision, in all active specs. */
  newDiscoveries: number;
  events: ActivityEvent[];
}

export type LogEntries = { entries: ImplementationLogEntry[] };
