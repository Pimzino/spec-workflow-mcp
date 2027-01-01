import assert from 'assert';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { parseCookies } from 'better-auth/cookies';
import { getMigrations } from 'better-auth/db/migration';
import { username } from 'better-auth/plugins/username';
import { runExclusive } from '../core/atomic-file.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type Person, ROLES } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
import { openDatabase, readState } from './auth-choice.js';
import { SignInTries, type TryRule } from './sign-in-tries.js';

export interface Token {
  id: string;
  name: string;
  /** The last characters, to tell tokens apart. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** How somebody signed in. The session keeps it, and it decides how long the session lasts. */
const SESSION_SECONDS = { local: 7 * 24 * 60 * 60 };
export type SignInMethod = keyof typeof SESSION_SECONDS;
export const SIGN_IN_METHODS = Object.keys(SESSION_SECONDS) as SignInMethod[];
/** Browsers keep a cookie for 400 days at most. */
const DEVICE_SECONDS = 400 * 24 * 60 * 60;
const LINK_MS = 30 * 60 * 1000;
/** For passwords that are checked here. */
const LOCAL_TRIES: TryRule = { free: 5, firstWaitSeconds: 10, maxWaitSeconds: 5 * 60 };

/** With a password only, there is one person. The name is never shown or asked for. */
const ONLY_USERNAME = 'admin';

const hashOf = (code: string) => createHash('sha256').update(code).digest('hex');
const newCode = () => randomBytes(32).toString('base64url');

/** Each step runs once, in this order. Never change one that was released: add another. The library looks after its own tables. */
const STEPS = [
  `CREATE UNIQUE INDEX account_provider ON account (providerId, accountId);
   CREATE TABLE link (hash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE, expiresAt INTEGER NOT NULL);
   CREATE TABLE token (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL, userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
     name TEXT NOT NULL, createdAt TEXT NOT NULL, lastUsedAt TEXT);
   CREATE TABLE try (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);`
];

function runSteps(db: DatabaseSync): void {
  const readVersion = () => Number(db.prepare('PRAGMA user_version').get()!.user_version);
  if (readVersion() > STEPS.length) throw new Error('auth.db is from a newer version of this program. Update it.');
  while (readVersion() < STEPS.length) {
    db.exec('BEGIN IMMEDIATE');
    // --auth-link can open the file at the same moment
    const version = readVersion();
    if (version < STEPS.length) db.exec(`${STEPS[version]} PRAGMA user_version = ${version + 1}`);
    db.exec('COMMIT');
  }
}

function createLibrary(database: DatabaseSync, secret: string, cookie: string, secure: boolean) {
  return betterAuth({
    // Its own routes stay closed, so this is never the address of anything
    baseURL: 'http://localhost',
    database,
    // Not "secret": an environment variable would win over that
    secrets: [{ version: 1, value: secret }],
    telemetry: { enabled: false },
    logger: { level: 'error' },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: MIN_PASSWORD_LENGTH, maxPasswordLength: MAX_PASSWORD_LENGTH },
    session: { expiresIn: SESSION_SECONDS.local, disableSessionRefresh: true, additionalFields: { method: { type: SIGN_IN_METHODS, input: false, required: true } } },
    databaseHooks: { session: { create: { before: async session => ({ data: { ...session, method: 'local' satisfies SignInMethod } }) } } },
    // People who sign in in different ways are different people, also with the same name or address
    account: { accountLinking: { enabled: false } },
    user: { additionalFields: { role: { type: [...ROLES], input: false }, method: { type: SIGN_IN_METHODS, input: false, required: true } } },
    // Behind a tunnel all visitors have one address, so one stranger could block everybody. SignInTries counts instead.
    rateLimit: { enabled: false },
    // Without useSecureCookies, which would put another prefix before the name
    advanced: { useSecureCookies: false, cookies: { session_token: { name: cookie, attributes: { secure, sameSite: 'strict' } } } },
    plugins: [username()]
  } satisfies BetterAuthOptions);
}
type Library = ReturnType<typeof createLibrary>;

interface Device {
  id: string;
  userId: string;
}

/** The people who may use the dashboard, with their passwords, sessions, links and tokens, in auth.db. */
export class Accounts {
  private readonly tries: SignInTries;
  private readonly secret: string;
  /** Cookies count for all ports of a computer, so the name has the port. Browsers accept __Host- only over HTTPS. */
  private readonly cookies: { local: string; secure: string };
  private readonly local: Library;
  private readonly secure: Library;

  private constructor(private readonly db: DatabaseSync, port: number) {
    this.secret = readState(db, 'secret');
    this.tries = new SignInTries(db);
    this.cookies = { local: `swm-${port}`, secure: `__Host-swm-${port}` };
    this.local = createLibrary(db, this.secret, this.cookies.local, false);
    this.secure = createLibrary(db, this.secret, this.cookies.secure, true);
  }

  static async open(port: number): Promise<Accounts> {
    const accounts = new Accounts(openDatabase(), port);
    await (await getMigrations(accounts.local.options)).runMigrations();
    runSteps(accounts.db);
    // One statement, because --auth-link can do this at the same moment. The library wants an email address, and names below .invalid never exist.
    const now = new Date().toISOString();
    accounts.db.prepare(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, username, displayUsername, role, method)
      VALUES (?, ?, ?, 0, ?, ?, ?, ?, 'admin', 'local') ON CONFLICT DO NOTHING`).run(randomUUID(), ONLY_USERNAME, `${ONLY_USERNAME}@local.invalid`, now, now, ONLY_USERNAME, ONLY_USERNAME);
    return accounts;
  }

  close(): void {
    this.db.close();
  }

  private getOnlyUser(): { id: string } {
    const user = this.db.prepare("SELECT id FROM user WHERE username = ? AND method = 'local'").get(ONLY_USERNAME);
    assert(user, 'auth.db has no person');
    return { id: String(user.id) };
  }

  /** With the secret, so a change of the mode ends links too. */
  private hashLink(code: string): string {
    return this.sign(`link ${code}`);
  }

  private sign(text: string): string {
    return createHmac('sha256', this.secret).update(text).digest('base64url');
  }

  /** Nobody has a password yet, so only a link gets somebody in. */
  needsSetup(): boolean {
    return this.db.prepare('SELECT 1 FROM account WHERE password IS NOT NULL LIMIT 1').get() === undefined;
  }

  /** The code of a link that sets the password. It works once. Only its hash is stored. */
  createLink(): string {
    const code = newCode();
    this.db.prepare('DELETE FROM link WHERE expiresAt <= ?').run(Date.now());
    this.db.prepare('INSERT INTO link (hash, userId, expiresAt) VALUES (?, ?, ?)').run(this.hashLink(code), this.getOnlyUser().id, Date.now() + LINK_MS);
    return code;
  }

  /** Sets the password and signs in. Returns the cookies. */
  async useLink(code: string, password: string, isSecure: boolean): Promise<{ person: Person; cookies: string[] }> {
    // The library counts like this, and would refuse the password when it is too late
    if (password.length > MAX_PASSWORD_LENGTH) throw new UserError('This password is too long.');
    const gone = new UserError('This link no longer works. It was used already, or it is too old.', 410);
    // Hashing a password takes a while, so nobody gets it for free
    if (!this.db.prepare('SELECT 1 FROM link WHERE hash = ? AND expiresAt > ?').get(this.hashLink(code), Date.now())) throw gone;
    const hash = await (await this.local.$context).password.hash(password);
    return this.exclusive(() => this.setPassword(code, password, hash, isSecure, gone));
  }

  /** One after another. A sign-in that has checked the old password must not get a session after the others have ended. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    return runExclusive('sign-in', task);
  }

  private async setPassword(code: string, password: string, hash: string, isSecure: boolean, gone: UserError): Promise<{ person: Person; cookies: string[] }> {
    const { internalAdapter } = await this.local.$context;
    // One statement, so of two browsers only one gets the row
    const link = this.db.prepare('DELETE FROM link WHERE hash = ? AND expiresAt > ? RETURNING userId').get(this.hashLink(code), Date.now());
    if (!link) throw gone;
    const userId = String(link.userId);
    this.db.prepare('DELETE FROM link WHERE userId = ?').run(userId);
    if (await internalAdapter.findCredentialAccount(userId)) await internalAdapter.updatePassword(userId, hash);
    else await internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: hash });
    await internalAdapter.deleteUserSessions(userId);
    this.tries.forget(`local ${userId}`);
    const session = await this.startSession(password, isSecure);
    assert(session, 'The password was just set');
    return session;
  }

  async signIn(password: string, cookieHeader: string | undefined, isSecure: boolean): Promise<{ person: Person; cookies: string[] }> {
    const { id } = this.getOnlyUser();
    // A stranger who guesses must not lock out a browser that this person signed in with before
    const device = this.findDevice(cookieHeader);
    const key = `local ${id}${device?.userId === id ? ` on ${device.id}` : ''}`;
    const session = await this.tries.run(key, LOCAL_TRIES, () => this.exclusive(() => this.startSession(password, isSecure)));
    if (!session) throw new UserError('Wrong password.', 401);
    return session;
  }

  /** Null for a wrong password. */
  private async startSession(password: string, isSecure: boolean): Promise<{ person: Person; cookies: string[] } | null> {
    const result = await (isSecure ? this.secure : this.local).api.signInUsername({
      body: { username: ONLY_USERNAME, password }, returnHeaders: true
    }).catch((error: { statusCode?: number }) => {
      if (error.statusCode === 401) return null;
      throw error;
    });
    if (!result) return null;
    assert(result.response, 'Signing in gives a session');
    const userId = result.response.user.id;
    const user = this.db.prepare('SELECT id, name, role FROM user WHERE id = ?').get(userId);
    const device = `${randomUUID()}.${userId}`;
    return {
      person: this.toPerson(user as unknown as Person),
      cookies: [
        ...result.headers.getSetCookie(),
        `${this.deviceCookie(isSecure)}=${device}.${this.signDevice(device, userId)}; Max-Age=${DEVICE_SECONDS}; Path=/; HttpOnly; SameSite=Strict${isSecure ? '; Secure' : ''}`
      ]
    };
  }

  private deviceCookie(isSecure: boolean): string {
    return `${isSecure ? this.cookies.secure : this.cookies.local}-device`;
  }

  /** With the password, so that a new one ends it. */
  private signDevice(device: string, userId: string): string {
    const account = this.db.prepare('SELECT password FROM account WHERE userId = ? AND password IS NOT NULL').get(userId);
    return this.sign(`device ${device} ${account?.password}`);
  }

  /** A browser that somebody signed in with before, even if nobody is signed in now. */
  findDevice(cookieHeader: string | undefined): Device | undefined {
    const cookies = parseCookies(cookieHeader ?? '');
    const value = cookies.get(this.deviceCookie(true)) ?? cookies.get(this.deviceCookie(false));
    const [id = '', userId = '', signature = ''] = value?.split('.') ?? [];
    const expected = Buffer.from(this.signDevice(`${id}.${userId}`, userId));
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected) ? { id, userId } : undefined;
  }

  /** Over a public address, only the cookie counts that no other site could have set. */
  async findPerson(cookieHeader: string | undefined, isLocal: boolean): Promise<Person | null> {
    const library = this.findLibrary(cookieHeader, isLocal);
    const session = await library?.api.getSession({ headers: new Headers({ cookie: cookieHeader! }) });
    return session ? this.toPerson(session.user) : null;
  }

  private findLibrary(cookieHeader: string | undefined, isLocal: boolean): Library | undefined {
    const cookies = parseCookies(cookieHeader ?? '');
    if (cookies.has(this.cookies.secure)) return this.secure;
    return isLocal && cookies.has(this.cookies.local) ? this.local : undefined;
  }

  private toPerson({ id, name, role }: { id: string; name: string; role: string }): Person {
    const known = ROLES.find(known => known === role);
    assert(known, `auth.db has an unknown role: ${role}`);
    return { id, name, role: known };
  }

  /** Returns the cookies that delete those of the session. */
  async signOut(cookieHeader: string | undefined, isLocal: boolean): Promise<string[]> {
    const library = this.findLibrary(cookieHeader, isLocal);
    assert(library, 'Only somebody who is signed in gets here');
    return (await library.api.signOut({ headers: new Headers({ cookie: cookieHeader! }), returnHeaders: true })).headers.getSetCookie();
  }

  listTokens(userId: string): Token[] {
    return this.db.prepare('SELECT id, name, hint, createdAt, lastUsedAt FROM token WHERE userId = ? ORDER BY createdAt DESC').all(userId) as unknown as Token[];
  }

  /** The only time that the token itself is known. */
  createToken(userId: string, name: string): { token: string } & Token {
    const token = `swm_${newCode()}`;
    const entry: Token = { id: randomUUID(), name, hint: token.slice(-4), createdAt: new Date().toISOString(), lastUsedAt: null };
    this.db.prepare('INSERT INTO token (id, hash, hint, userId, name, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entry.id, hashOf(token), entry.hint, userId, name, entry.createdAt);
    return { token, ...entry };
  }

  deleteToken(userId: string, id: string): void {
    const { changes } = this.db.prepare('DELETE FROM token WHERE id = ? AND userId = ?').run(id, userId);
    if (changes === 0) throw new UserError('Token not found', 404);
  }

  /** The person behind the token of an agent, with the role they have now. */
  findTokenOwner(authorization: string | undefined): Person & { token: string } | null {
    const token = /^Bearer (swm_[\w-]+)$/i.exec(authorization ?? '')?.[1];
    const row = token && this.db.prepare(`SELECT token.id AS tokenId, token.name AS token, token.lastUsedAt, user.id, user.name, user.role
      FROM token JOIN user ON user.id = token.userId WHERE token.hash = ?`).get(hashOf(token));
    if (!row) return null;
    const now = new Date().toISOString();
    // To the minute is enough, and an agent can make many calls
    if (String(row.lastUsedAt).slice(0, 16) !== now.slice(0, 16)) this.db.prepare('UPDATE token SET lastUsedAt = ? WHERE id = ?').run(now, row.tokenId);
    return { ...this.toPerson(row as unknown as Person), token: String(row.token) };
  }
}
