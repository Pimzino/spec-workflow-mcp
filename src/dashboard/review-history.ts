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

  /** Call it before the file of the review is saved, and what it returns after that. The entry does not show until then. */
  add(project: string, action: ReviewRecord['action'], approval: ApprovalRequest, { id, name, token }: Person & { token?: string }): (saved: boolean) => void {
    const at = action === 'requested' ? approval.createdAt : action === 'undone' ? new Date().toISOString() : approval.respondedAt!;
    try {
      const { lastInsertRowid } = this.db.prepare(`INSERT INTO review (project, approvalId, action, at, version, title, filePath, category, categoryName, userId, person, agent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(UNSAVED + realFolder(project), approval.id, action, at, approval.documentVersion ?? null, approval.title, approval.filePath, approval.category ?? null, approval.categoryName ?? null, id, name, token ?? null);
      return saved => {
        try {
          this.finish(Number(lastInsertRowid), saved);
        } catch (error) {
          // The review itself is as the person was told, and the next start finishes this
          console.error(`The entry for ${approval.id} shows in the history after the next start:`, error);
        }
      };
    } catch (error) {
      console.error('Cannot write to auth.db:', error);
      throw new UserError('The history cannot be written right now, so nothing was saved. Try again in a moment.', 503);
    }
  }

  private finish(id: number, saved: boolean): void {
    if (saved) this.db.prepare('UPDATE review SET project = substr(project, ?) WHERE id = ?').run(UNSAVED.length + 1, id);
    else this.db.prepare('DELETE FROM review WHERE id = ?').run(id);
  }

  /**
   * For entries of a dashboard that was killed while it saved: each one stays if the review was saved too. Call it before
   * anybody can decide. `find` returns null for a review that is gone, and undefined when nobody can look.
   */
  async finishAll(find: (project: string, approvalId: string) => Promise<ApprovalRequest | null | undefined>): Promise<void> {
    const entries = this.db.prepare('SELECT * FROM review WHERE substr(project, 1, ?) = ?').all(UNSAVED.length, UNSAVED) as unknown as (ReviewRecord & { id: number; project: string })[];
    for (const entry of entries) {
      const approval = await find(entry.project.slice(UNSAVED.length), entry.approvalId);
      if (approval === undefined) continue;
      const isOvertaken = this.db.prepare('SELECT 1 FROM review WHERE approvalId = ? AND id > ?').get(entry.approvalId, entry.id) !== undefined;
      this.finish(entry.id, isOvertaken || wasSaved(entry, approval));
    }
  }

  /** Files can come from anybody, so some lack a category. In the order in which they were recorded. Older entries have the path as it was in the list. */
  list(project: string): ReviewRecord[] {
    return this.db.prepare('SELECT * FROM review WHERE project IN (?, ?) ORDER BY id').all(project, realFolder(project)) as unknown as ReviewRecord[];
  }
}

/** Before the folder of an entry while its review is being saved. No folder begins like this. */
const UNSAVED = 'unsaved: ';

function wasSaved(entry: ReviewRecord, approval: ApprovalRequest | null): boolean {
  // An agent can only delete a review with a decision
  if (!approval) return entry.action !== 'requested' && entry.action !== 'undone';
  if (entry.action === 'undone') return approval.status === 'pending' || approval.respondedAt! > entry.at;
  return matches(entry, approval);
}

/** A project can be in the list under several paths. */
export function realFolder(project: string): string {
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
