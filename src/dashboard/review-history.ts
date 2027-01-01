import type { DatabaseSync } from 'node:sqlite';
import type { Person } from '../core/auth-mode.js';
import type { ApprovalRequest } from './approval-storage.js';

export interface ReviewRecord extends Pick<ApprovalRequest, 'title' | 'filePath' | 'category' | 'categoryName'> {
  approvalId: string;
  action: 'requested' | 'undone' | Exclude<ApprovalRequest['status'], 'pending'>;
  at: string;
  /** Of the document that the decision is about. */
  version: string | null;
  person: string;
  /** The name of the token, when an agent asked. */
  agent: string | null;
}

/**
 * Who asked for a review and who decided, for good. This is in auth.db and not in the file of the review,
 * because agents delete that file after use, and every program on this computer can change it.
 */
export class ReviewHistory {
  constructor(private readonly db: DatabaseSync) {}

  add(project: string, action: ReviewRecord['action'], approval: ApprovalRequest, { id, name, token }: Person & { token?: string }): void {
    const at = action === 'requested' ? approval.createdAt : action === 'undone' ? new Date().toISOString() : approval.respondedAt!;
    this.db.prepare(`INSERT INTO review (project, approvalId, action, at, version, title, filePath, category, categoryName, userId, person, agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(project, approval.id, action, at, approval.documentVersion ?? null, approval.title, approval.filePath, approval.category ?? null, approval.categoryName ?? null, id, name, token ?? null);
  }

  /** Files can come from anybody, so some lack a category. In the order in which they were recorded. */
  list(project: string): ReviewRecord[] {
    return this.db.prepare('SELECT * FROM review WHERE project = ? ORDER BY id').all(project) as unknown as ReviewRecord[];
  }
}

/** Whether a record is about what the file of the review says now. */
export function matches(record: ReviewRecord | undefined, approval: ApprovalRequest): boolean {
  return record !== undefined
    && (['title', 'filePath', 'category', 'categoryName'] as const).every(key => record[key] === (approval[key] ?? null))
    && (record.action === 'requested'
      ? record.at === approval.createdAt
      : record.action === approval.status && record.at === approval.respondedAt && record.version === (approval.documentVersion ?? null));
}
