import assert from 'assert';
import { randomBytes } from 'crypto';
import { chmodSync, closeSync, existsSync, openSync, readFileSync, realpathSync, renameSync } from 'fs';
import { dirname, isAbsolute, join, relative } from 'path';
import { DatabaseSync } from 'node:sqlite';
import { AUTH_MODES, type AuthMode, hasLogin, LOGIN_HELP, StartRefused } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
import { ensureGlobalDir, getGlobalDir } from '../core/global-dir.js';
import { isRecord } from '../core/json-file.js';
import { PathUtils } from '../core/path-utils.js';
import { ProjectRegistry } from '../core/project-registry.js';
import { SettingsManager } from './settings-manager.js';

/** People, sessions, links and tokens. It also knows the mode, so that losing settings.json never turns a login off. */
const databasePath = () => join(getGlobalDir(), 'auth.db');

export interface AuthChoice {
  mode: AuthMode;
  /** Chosen for this start, so the page cannot change it. */
  fixed: boolean;
}

function parseMode(value: unknown): AuthMode {
  const mode = AUTH_MODES.find(known => known === value);
  if (!mode) throw new Error(`The login must be ${AUTH_MODES.join(', ')}, not "${value}"`);
  return mode;
}

/** Strict, unlike SettingsManager: a damaged file must not turn a login off. */
function readSettings(): AuthMode {
  const path = join(getGlobalDir(), 'settings.json');
  if (!existsSync(path)) return 'off';
  const settings: unknown = JSON.parse(readFileSync(path, 'utf-8'));
  assert(isRecord(settings), 'expected an object with settings');
  return parseMode(settings.auth ?? 'off');
}

/** Only the owner can read the file. */
export function openDatabase(): DatabaseSync {
  closeSync(openSync(databasePath(), 'a', 0o600));
  chmodSync(databasePath(), 0o600);
  // DatabaseSync is the name that every Node.js 26 has. Database exists since 26.11.
  return new DatabaseSync(databasePath(), { timeout: 5000 });
}

export function readState(db: DatabaseSync, key: 'mode' | 'secret'): string {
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
  const problem = settings.problem ?? database.problem
    ?? (hasLogin(settings.mode!) === hasLogin(database.mode!) ? undefined : `${hasLogin(settings.mode!) ? 'auth.db' : 'settings.json'} does not know about the login`);
  // Setting up a login again gives out no data, so that is the one way on
  if (problem && !(flag !== undefined && hasLogin(mode!))) {
    throw new StartRefused(`The dashboard did not start, because it is not clear whether it has a login.

Reason: ${problem}
Folder: ${getGlobalDir()}

Bring the file back from a backup, or start once with --auth password to set up the login again.
Help: ${LOGIN_HELP}`);
  }
  return { mode: mode!, fixed: chosen !== undefined };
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

/** The folder with auth.db, without links. */
const findFolder = () => existsSync(getGlobalDir()) ? realpathSync(getGlobalDir()) : getGlobalDir();

function contains(path: string, folder: string): boolean {
  if (!existsSync(path)) return false;
  const way = relative(realpathSync(path), folder);
  return !way.startsWith('..') && !isAbsolute(way);
}

/** For a new project. Once it is in the list, the dashboard would not start any more. */
export function checkNewProject(...paths: string[]): void {
  if (existsSync(databasePath()) && paths.some(path => contains(PathUtils.translatePath(path), findFolder()))) {
    throw new UserError(`This folder cannot be a project, because the login of the dashboard is stored in it: ${paths[0]}`);
  }
}

/** An agent or a commit must not get at the people and sessions. */
export async function checkFolder(): Promise<void> {
  const folder = findFolder();
  const refuse = (place: string) => {
    throw new StartRefused(`A login needs a folder that is not in a project, but ${getGlobalDir()} is inside ${place}.
Set SPEC_WORKFLOW_HOME to another folder, here and for every AI tool that starts the server itself.
Help: ${LOGIN_HELP}`);
  };
  for (let parent = folder; ; parent = dirname(parent)) {
    if (existsSync(join(parent, '.git'))) refuse(`the Git repository ${parent}`);
    if (parent === dirname(parent)) break;
  }
  for (const { projectPath, workflowRootPath } of await new ProjectRegistry().getAllProjects()) {
    for (const path of [projectPath, workflowRootPath]) {
      if (contains(PathUtils.translatePath(path), folder)) refuse(`the project ${path}`);
    }
  }
}
