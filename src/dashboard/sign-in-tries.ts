import type { DatabaseSync } from 'node:sqlite';
import { TooManyTries } from '../core/errors.js';

/** Each way to sign in has its own. The wait doubles with every wrong password after the free ones. */
export interface TryRule {
  free: number;
  firstWaitSeconds: number;
  maxWaitSeconds: number;
}

/** After the last try. */
const FORGET_MS = 24 * 60 * 60 * 1000;

/** Waits after wrong passwords, longer each time, also after a restart. A key names the way to sign in and the person. */
export class SignInTries {
  constructor(private readonly db: DatabaseSync) {}

  /** Runs `check`, which returns null for a wrong password. The try counts before that, so sending many at once does not help. */
  async run<T>(key: string, rule: TryRule, check: () => Promise<T | null>): Promise<T | null> {
    const before = this.db.prepare('SELECT count, until FROM try WHERE key = ?').get(key) as { count: number; until: number } | undefined;
    const wait = Math.ceil(((before?.until ?? 0) - Date.now()) / 1000);
    if (wait > 0) throw new TooManyTries(wait);
    const count = (before?.count ?? 0) + 1;
    const next = count < rule.free ? 0 : Math.min(rule.maxWaitSeconds, rule.firstWaitSeconds * 2 ** (count - rule.free));
    this.db.prepare('INSERT INTO try (key, count, until) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET count = excluded.count, until = excluded.until')
      .run(key, count, Date.now() + next * 1000);
    // Strangers can try names without an end
    this.db.prepare('DELETE FROM try WHERE until < ?').run(Date.now() - FORGET_MS);
    try {
      const result = await check();
      if (result !== null) this.forget(key);
      return result;
    } catch (error) {
      // Nobody knows whether the password was right, so it does not count
      this.db.prepare('UPDATE try SET count = count - 1, until = ? WHERE key = ?').run(Date.now(), key);
      this.db.prepare('DELETE FROM try WHERE key = ? AND count = 0').run(key);
      throw error;
    }
  }

  forget(key: string): void {
    this.db.prepare('DELETE FROM try WHERE key = ?').run(key);
  }
}
