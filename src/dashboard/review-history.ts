import { existsSync, realpathSync } from 'fs';
import type { DatabaseSync } from 'node:sqlite';
import type { Person } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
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

  /** Call it before the file of the review is saved. Returns how to take the entry back when that fails. */
  add(project: string, action: ReviewRecord['action'], approval: ApprovalRequest, { id, name, token }: Person & { token?: string }): () => void {
    const at = action === 'requested' ? approval.createdAt : action === 'undone' ? new Date().toISOString() : approval.respondedAt!;
    try {
      const { lastInsertRowid } = this.db.prepare(`INSERT INTO review (project, approvalId, action, at, version, title, filePath, category, categoryName, userId, person, agent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(realFolder(project), approval.id, action, at, approval.documentVersion ?? null, approval.title, approval.filePath, approval.category ?? null, approval.categoryName ?? null, id, name, token ?? null);
      return () => {
        try {
          this.db.prepare('DELETE FROM review WHERE id = ?').run(lastInsertRowid);
        } catch (error) {
          // What went wrong before this is what the person has to know
          console.error(`The history says that ${approval.id} was ${action} at ${at}, but that was not saved:`, error);
        }
      };
    } catch (error) {
      console.error('Cannot write to auth.db:', error);
      throw new UserError('The history cannot be written right now, so nothing was saved. Try again in a moment.', 503);
    }
  }

  /** Files can come from anybody, so some lack a category. In the order in which they were recorded. Older entries have the path as it was in the list. */
  list(project: string): ReviewRecord[] {
    return this.db.prepare('SELECT * FROM review WHERE project IN (?, ?) ORDER BY id').all(project, realFolder(project)) as unknown as ReviewRecord[];
  }
}

/** A project can be in the list under several paths. */
function realFolder(project: string): string {
  return existsSync(project) ? realpathSync.native(project) : project;
}

/** Whether a record is about what the file of the review says now. */
export function matches(record: ReviewRecord | undefined, approval: ApprovalRequest): boolean {
  return record !== undefined
    && (['title', 'filePath', 'category', 'categoryName'] as const).every(key => record[key] === (approval[key] ?? null))
    && (record.action === 'requested'
      ? record.at === approval.createdAt
      : record.action === approval.status && record.at === approval.respondedAt && record.version === (approval.documentVersion ?? null));
}
