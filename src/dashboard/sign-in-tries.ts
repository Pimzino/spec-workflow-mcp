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
    const keys = Object.keys(rules);
    this.checkWait(keys);
    for (const [key, rule] of Object.entries(rules)) this.count(key, rule);
    try {
      const result = await check();
      if (result !== null) for (const key of keys) this[settle(result)](key);
      return result;
    } catch (error) {
      // Nobody knows whether the password was right
      for (const [key, rule] of Object.entries(rules)) if (!rule.countsWithoutAnswer) this.undo(key);
      throw error;
    }
  }

  /** Whoever has to wait does not get any further. */
  checkWait(keys: string[]): void {
    const until = Math.max(...keys.map(key => Number(this.db.prepare('SELECT until FROM try WHERE key = ?').get(key)?.until ?? 0)));
    const wait = Math.ceil((until - Date.now()) / 1000);
    if (wait > 0) throw new TooManyTries(wait);
  }

  count(key: string, rule: TryRule): void {
    const now = Date.now();
    // Strangers can try names without an end
    this.db.prepare('DELETE FROM try WHERE forgetAt < ?').run(now);
    const count = Number(this.db.prepare('SELECT count FROM try WHERE key = ?').get(key)?.count ?? 0) + 1;
    const until = now + (count < rule.free ? 0 : Math.min(rule.maxWaitSeconds, rule.firstWaitSeconds * 2 ** (count - rule.free))) * 1000;
    this.db.prepare('INSERT INTO try (key, count, until, forgetAt) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET count = excluded.count, until = excluded.until, forgetAt = excluded.forgetAt')
      .run(key, count, until, Math.max(until, now + rule.forgetSeconds * 1000));
  }

  /** This try does not count. The ones before it still do. */
  private undo(key: string): void {
    this.db.prepare('UPDATE try SET count = count - 1, until = ? WHERE key = ?').run(Date.now(), key);
    this.db.prepare('DELETE FROM try WHERE key = ? AND count = 0').run(key);
  }

  has(key: string): boolean {
    return this.db.prepare('SELECT 1 FROM try WHERE key = ?').get(key) !== undefined;
  }

  forget(key: string): void {
    this.db.prepare('DELETE FROM try WHERE key = ?').run(key);
  }
}
