import type { DatabaseSync } from 'node:sqlite';
import { TooManyTries } from '../core/errors.js';

/** Each way to sign in has its own. The wait doubles with every wrong password after the free ones. */
export interface TryRule {
  free: number;
  firstWaitSeconds: number;
  maxWaitSeconds: number;
  /** After the last wrong password, when nobody has to wait. */
  forgetSeconds: number;
  /** Also count a try that nobody answered, because another program may have counted it. */
  countsWithoutAnswer?: true;
}

/** Waits after wrong passwords, longer each time, also after a restart. A key names the way to sign in and the person. */
export class SignInTries {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Runs `check`, which returns null for a wrong password. The try counts before that, so sending many at once does not help.
   * A right password clears the count, unless `settle` says that only this try does not count.
   */
  async run<T>(rules: Record<string, TryRule>, check: () => Promise<T | null>, settle: (result: T) => 'forget' | 'undo' = () => 'forget'): Promise<T | null> {
    const now = Date.now();
    // Strangers can try names without an end
    this.db.prepare('DELETE FROM try WHERE forgetAt < ?').run(now);
    const limits = Object.entries(rules).map(([key, rule]) => ({ key, rule, before: this.db.prepare('SELECT count, until FROM try WHERE key = ?').get(key) as { count: number; until: number } | undefined }));
    const wait = Math.ceil((Math.max(...limits.map(({ before }) => before?.until ?? 0)) - now) / 1000);
    if (wait > 0) throw new TooManyTries(wait);
    for (const { key, rule, before } of limits) {
      const count = (before?.count ?? 0) + 1;
      const until = now + (count < rule.free ? 0 : Math.min(rule.maxWaitSeconds, rule.firstWaitSeconds * 2 ** (count - rule.free))) * 1000;
      this.db.prepare('INSERT INTO try (key, count, until, forgetAt) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET count = excluded.count, until = excluded.until, forgetAt = excluded.forgetAt')
        .run(key, count, until, Math.max(until, now + rule.forgetSeconds * 1000));
    }
    try {
      const result = await check();
      if (result !== null) for (const { key } of limits) this[settle(result)](key);
      return result;
    } catch (error) {
      // Nobody knows whether the password was right
      for (const { key, rule } of limits) if (!rule.countsWithoutAnswer) this.undo(key);
      throw error;
    }
  }

  /** This try does not count. The ones before it still do. */
  private undo(key: string): void {
    this.db.prepare('UPDATE try SET count = count - 1, until = ? WHERE key = ?').run(Date.now(), key);
    this.db.prepare('DELETE FROM try WHERE key = ? AND count = 0').run(key);
  }

  forget(key: string): void {
    this.db.prepare('DELETE FROM try WHERE key = ?').run(key);
  }
}
