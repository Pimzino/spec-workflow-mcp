import { existsSync, realpathSync } from 'fs';
import type { DatabaseSync } from 'node:sqlite';
import type { Person } from '../core/auth-mode.js';
import { changeReviews } from '../core/approval-files.js';
import { UserError } from '../core/errors.js';
import type { ApprovalRequest, ApprovalStorage } from './approval-storage.js';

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
    const folder = realFolder(project);
    const write = (entry: number | bigint | null, prefix = '') => this.db.prepare(`INSERT OR REPLACE INTO review (id, project, approvalId, action, at, version, title, filePath, category, categoryName, userId, person, agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(entry, prefix + folder, approval.id, action, at, approval.documentVersion ?? null, approval.title, approval.filePath, approval.category ?? null, approval.categoryName ?? null, id, name, token ?? null).lastInsertRowid;
    try {
      const entry = write(null, UNSAVED);
      return saved => {
        try {
          if (saved) write(entry);
          else this.remove(entry);
        } catch (error) {
          // The review is as the person was told, and finishAll does the rest
          console.error(`The entry for ${approval.id} is not finished:`, error);
        }
      };
    } catch (error) {
      console.error('Cannot write to auth.db:', error);
      throw new UserError('The history cannot be written right now, so nothing was saved. Try again in a moment.', 503);
    }
  }

  private remove(entry: number | bigint): void {
    this.db.prepare('DELETE FROM review WHERE id = ?').run(entry);
  }

  /**
   * For entries of a dashboard that was killed while it saved. One goes only when it is certain that the change was not saved,
   * and all others show from now on. Another dashboard may be saving right now, so this waits for its turn.
   */
  async finishAll(storage: ApprovalStorage): Promise<void> {
    const folder = realFolder(storage.projectPath);
    const find = () => this.db.prepare('SELECT * FROM review WHERE project = ? ORDER BY id').all(UNSAVED + folder) as unknown as (ReviewRecord & { id: number })[];
    if (find().length === 0) return;
    await changeReviews(storage.projectPath, async () => {
      for (const entry of find()) {
        const next = this.db.prepare('SELECT action FROM review WHERE approvalId = ? AND project IN (?, ?) AND id > ? ORDER BY id LIMIT 1')
          .get(entry.approvalId, folder, UNSAVED + folder, entry.id) as Pick<ReviewRecord, 'action'> | undefined;
        if (wasNeverSaved(entry, next, await storage.getApproval(entry.approvalId))) this.remove(entry.id);
        else this.db.prepare('UPDATE review SET project = ? WHERE id = ?').run(folder, entry.id);
      }
    });
  }

  /** Files can come from anybody, so some lack a category. In the order in which they were recorded. Older entries have the path as it was in the list. */
  list(project: string): ReviewRecord[] {
    return this.db.prepare('SELECT * FROM review WHERE project IN (?, ?) ORDER BY id').all(project, realFolder(project)) as unknown as ReviewRecord[];
  }
}

/** Before the folder of an entry while its review is being saved. No folder begins like this. */
const UNSAVED = 'unsaved: ';

/** Decisions and undos take turns. So two of a kind in a row, or a review that is not as the entry says, prove it. */
function wasNeverSaved({ action, at }: ReviewRecord, next: Pick<ReviewRecord, 'action'> | undefined, approval: ApprovalRequest | null): boolean {
  if (action === 'requested') return false;
  if (next) return (action === 'undone') === (next.action === 'undone');
  if (!approval) return false;
  return action === 'undone' ? approval.status !== 'pending' && approval.respondedAt! < at : approval.respondedAt !== at;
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
