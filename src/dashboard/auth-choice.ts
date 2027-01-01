import assert from 'assert';
import { randomBytes } from 'crypto';
import { chmodSync, closeSync, existsSync, openSync, renameSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { type AuthMode, hasLogin, LOGIN_HELP, StartRefused } from '../core/auth-mode.js';
import { ensureGlobalDir, getGlobalDir } from '../core/global-dir.js';
import { databasePath, parseMode, readSettings } from './auth-folder.js';
import { SettingsManager } from './settings-manager.js';

export interface AuthChoice {
  mode: AuthMode;
  /** What the dashboard runs with, whatever is chosen here. */
  saved: AuthMode;
  /** Chosen for this start, so the page cannot change it. */
  fixed: boolean;
}

/** Only the owner can read the file. */
export function openDatabase(): DatabaseSync {
  closeSync(openSync(databasePath(), 'a', 0o600));
  chmodSync(databasePath(), 0o600);
  // DatabaseSync is the name that every Node.js 26 has. Database exists since 26.11.
  return new DatabaseSync(databasePath(), { timeout: 5000 });
}

export function readState(db: DatabaseSync, key: 'mode' | 'secret' | 'people'): string {
  const row = db.prepare('SELECT value FROM state WHERE key = ?').get(key);
  assert(row, `auth.db has no ${key}`);
  return String(row.value);
}

function readDatabase(): AuthMode {
  if (!existsSync(databasePath())) return 'off';
  const db = openDatabase();
  try {
    return parseMode(readState(db, 'mode'));
  } finally {
    db.close();
  }
}

/** What is wrong with a file, or the mode it names. */
function attempt(name: string, read: () => AuthMode): { mode?: AuthMode; problem?: string } {
  try {
    return { mode: read() };
  } catch (error) {
    return { problem: `${name} cannot be read: ${(error as Error).message}` };
  }
}

/** Reads the choice and changes nothing. --auth wins over the variable, and both win over what is saved. */
export function chooseMode(flag?: string): AuthChoice {
  const chosen = flag ?? (process.env.SPEC_WORKFLOW_AUTH || undefined);
  const settings = attempt('settings.json', readSettings);
  const database = attempt('auth.db', readDatabase);
  const mode = chosen === undefined ? settings.mode : parseMode(chosen);
  // A damaged file must not turn accounts into a password, which would remove people
  const known = [settings.mode, database.mode].find(saved => saved && hasLogin(saved)) ?? 'password';
  const problem = settings.problem ?? database.problem
    ?? (hasLogin(settings.mode!) === hasLogin(database.mode!) ? undefined : `${hasLogin(settings.mode!) ? 'auth.db' : 'settings.json'} does not know about the login`);
  // Setting up a login again gives out no data, so that is the one way on
  if (problem && !(flag !== undefined && hasLogin(mode!))) {
    throw new StartRefused(`The dashboard did not start, because it is not clear whether it has a login.

Reason: ${problem}
Folder: ${getGlobalDir()}

Bring the file back from a backup, or start once with --auth ${known} to set up the login again.${existsSync(databasePath()) || !settings.problem ? '' : '\nIf you never had a login, delete settings.json. It has only your cleanup jobs then.'}
Help: ${LOGIN_HELP}`);
  }
  return { mode: mode!, saved: settings.mode ?? mode!, fixed: chosen !== undefined };
}

/** People stay when a login is turned off. Going on with one password would remove them, which the page must not do. */
export function hasAccounts(): boolean {
  if (!existsSync(databasePath())) return false;
  const db = openDatabase();
  try {
    // Missing in a database from before there were accounts
    return db.prepare("SELECT 1 FROM state WHERE key = 'people' AND value = 'accounts'").get() !== undefined;
  } finally {
    db.close();
  }
}

/** Remembers the choice in both files. */
export async function saveMode(mode: AuthMode): Promise<void> {
  const settings = attempt('settings.json', readSettings);
  const database = attempt('auth.db', readDatabase);
  if (hasLogin(mode) || existsSync(databasePath())) {
    await ensureGlobalDir();
    if (database.problem) renameSync(databasePath(), `${databasePath()}.damaged-${Date.now()}`);
    if (database.mode !== mode) {
      const db = openDatabase();
      try {
        db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
        const save = db.prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
        save.run('mode', mode);
        // The secret signs cookies and links. A new one with every change of the mode ends them all.
        save.run('secret', randomBytes(32).toString('base64url'));
        db.exec('COMMIT');
      } finally {
        db.close();
      }
    }
  }
  if (settings.mode !== mode) await new SettingsManager().setAuth(mode);
}
