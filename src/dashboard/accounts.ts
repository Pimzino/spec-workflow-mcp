import assert from 'assert';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint } from 'better-auth/api';
import { parseCookies, setSessionCookie } from 'better-auth/cookies';
import { getMigrations } from 'better-auth/db/migration';
import { username } from 'better-auth/plugins/username';
import { runExclusive } from '../core/atomic-file.js';
import { setTimeout as sleep } from 'timers/promises';
import { type AuthMode, hasRole, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type Person, type Role, ROLES, USERNAME } from '../core/auth-mode.js';
import { TooManyTries, UserError } from '../core/errors.js';
import { DirectoryError, type DirectoryGroup, type DirectoryPerson, type DomainController, type LockRule } from './active-directory.js';
import { openDatabase, readState } from './auth-choice.js';
import { CompanyLogins, FLOW_SECONDS, isPaused, providerId, type Returned, type Start } from './company-login.js';
import { describeCertificate, directoryId, DirectoryLogins, type DirectoryRole, readCertificate, type Settings as DirectorySettings, toRule } from './directory-login.js';
import { findRole, type GroupRole } from './group-roles.js';
import { type Connection, rolesByHand, SignInProblem } from './providers.js';
import { ReviewHistory } from './review-history.js';
import { SignInTries, type TryRule } from './sign-in-tries.js';

export interface Token {
  id: string;
  name: string;
  /** The last characters, to tell tokens apart. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** Whose agent uses it, and how that person signs in. */
  owner: string;
  method: SignInMethod;
  /** Until the owner signs in with the company login again, or Active Directory answers. */
  paused: boolean;
}

/** Without a role, somebody waits for an admin or is in no group any more. A blocked person was removed and must not come back by signing in. */
export type Standing = Role | 'none' | 'blocked';

/** Somebody in the list of people. */
export interface Account {
  id: string;
  name: string;
  username: string;
  method: SignInMethod;
  role: Standing;
  /** Whether an admin gives the role. Otherwise the groups of the company do. */
  roleByHand: boolean;
  /** Came with a company login that is not the one of now. */
  isOld: boolean;
  lastSignInAt: string | null;
  hasPassword: boolean;
  /** Of the newest link that nobody has used. */
  linkExpiresAt: string | null;
}

/** What the first admin chooses together with the password. */
export interface Identity {
  name: string;
  username: string;
}

/** Shows that it is really the person who asks: the password, or the code from a new sign-in with the company login. */
export interface Proof {
  password?: string;
  confirmation?: string;
}

interface SignedIn {
  person: Person;
  cookies: string[];
}

/** How somebody signed in. The session keeps it, and it decides how long the session lasts. */
const SESSION_SECONDS = { local: 7 * 24 * 60 * 60, sso: 12 * 60 * 60, ad: 12 * 60 * 60 };
export type SignInMethod = keyof typeof SESSION_SECONDS;
export const SIGN_IN_METHODS = Object.keys(SESSION_SECONDS) as SignInMethod[];
/** Browsers keep a cookie for 400 days at most. */
const DEVICE_SECONDS = 400 * 24 * 60 * 60;
/** As long as a company login may take, and longer than the page waits for the answer to a new password, see ChangePassword.tsx. */
const RENEWED_MS = FLOW_SECONDS * 1000;
const LINK_MS = 30 * 60 * 1000;
/** The other person may read the message tomorrow. */
const INVITATION_MS = 24 * 60 * 60 * 1000;
/** For passwords that are checked here. */
const LOCAL_TRIES: TryRule = { free: 5, firstWaitSeconds: 10, maxWaitSeconds: 5 * 60, forgetSeconds: 24 * 60 * 60 };
/** Every refusal takes this long, so that nobody can tell why. */
const REFUSAL_MS = 1_500;
/** Without an answer from Active Directory, tokens pause after this. Nobody would notice that their owner has left. */
const DIRECTORY_MS = 24 * 60 * 60 * 1000;

/** The first person, until they have chosen a name. With a password only, nobody is ever asked for one. */
const FIRST_USERNAME = 'admin';

const hashOf = (code: string) => createHash('sha256').update(code).digest('hex');
const newCode = () => randomBytes(32).toString('base64url');

/** Each step runs once, in this order. Never change one that was released: add another. The library looks after its own tables. */
const STEPS = [
  `CREATE UNIQUE INDEX account_provider ON account (providerId, accountId);
   CREATE TABLE link (hash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE, expiresAt INTEGER NOT NULL);
   CREATE TABLE token (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL, userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
     name TEXT NOT NULL, createdAt TEXT NOT NULL, lastUsedAt TEXT);
   CREATE TABLE try (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);`,
  // An empty name is one that nobody has chosen yet. Without a reference to the person, because records stay when people leave.
  `UPDATE user SET name = '';
   INSERT INTO state (key, value) VALUES ('people', 'password');
   CREATE TABLE review (id INTEGER PRIMARY KEY, project TEXT NOT NULL, approvalId TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL, version TEXT, title TEXT NOT NULL,
     filePath TEXT NOT NULL, category TEXT, categoryName TEXT, userId TEXT NOT NULL, person TEXT NOT NULL, agent TEXT);
   CREATE INDEX review_project ON review (project);`,
  // The groups are those of the last sign-in, so that a new role for a group counts at once
  `CREATE TABLE sign_in_method (method TEXT PRIMARY KEY, isOn INTEGER NOT NULL, settings TEXT NOT NULL, secret TEXT NOT NULL);
   CREATE TABLE person_groups (userId TEXT PRIMARY KEY REFERENCES user (id) ON DELETE CASCADE, names TEXT NOT NULL);`,
  // What Active Directory said last about somebody
  `ALTER TABLE try ADD COLUMN forgetAt INTEGER NOT NULL DEFAULT 0;
   UPDATE try SET forgetAt = until + 86400000;
   CREATE TABLE directory_person (userId TEXT PRIMARY KEY REFERENCES user (id) ON DELETE CASCADE, passwordSetAt TEXT NOT NULL, checkedAt INTEGER NOT NULL);`
];

/**
 * The session that came after a new password, by the hash of the cookie and by the ID of the one before. The browser may
 * not have the answer yet, also after a restart. Not a step, because 2027.1.0 can use the file with this table in it.
 */
const RENEWED = 'CREATE TABLE IF NOT EXISTS renewed (before TEXT PRIMARY KEY, session TEXT NOT NULL, until INTEGER NOT NULL)';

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

/** Starts a session for somebody whose identity was checked here. Without a path, so it can never be a route. */
const signInAs = {
  id: 'sign-in-as',
  endpoints: {
    signInAs: createAuthEndpoint({ method: 'POST', metadata: { $Infer: { body: {} as { userId: string } } } }, async ctx => {
      const { userId } = ctx.body;
      const { internalAdapter } = ctx.context;
      const [session, user] = [await internalAdapter.createSession(userId), await internalAdapter.findUserById(userId)];
      assert(session && user, 'The person was just checked');
      await setSessionCookie(ctx, { session, user }, false, { maxAge: Math.round((session.expiresAt.getTime() - Date.now()) / 1000) });
    })
  }
} satisfies BetterAuthPlugin;

function createLibrary(database: DatabaseSync, secret: string, cookie: string, secure: boolean) {
  const toMethod = (userId: string) => String(database.prepare('SELECT method FROM user WHERE id = ?').get(userId)!.method) as SignInMethod;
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
    databaseHooks: { session: { create: { before: async session => {
      const method = toMethod(session.userId);
      return { data: { ...session, method, expiresAt: new Date(Date.now() + SESSION_SECONDS[method] * 1000) } };
    } } } },
    // People who sign in in different ways are different people, also with the same name or address
    account: { accountLinking: { enabled: false } },
    user: {
      additionalFields: {
        role: { type: [...ROLES], input: false },
        method: { type: SIGN_IN_METHODS, input: false, required: true },
        lastSignInAt: { type: 'date', input: false, required: false }
      }
    },
    // Behind a tunnel all visitors have one address, so one stranger could block everybody. SignInTries counts instead.
    rateLimit: { enabled: false },
    // Without useSecureCookies, which would put another prefix before the name
    advanced: { useSecureCookies: false, cookies: { session_token: { name: cookie, attributes: { secure, sameSite: 'strict' } } } },
    plugins: [username({ minUsernameLength: 2, usernameValidator: name => USERNAME.test(name) }), signInAs]
  } satisfies BetterAuthOptions);
}
type Library = ReturnType<typeof createLibrary>;

/** Somebody, as their domain described them. */
interface FromDirectory {
  provider: string;
  person: DirectoryPerson;
}

interface Device {
  id: string;
  userId: string;
}

/** The people who may use the dashboard, with their passwords, sessions, links and tokens, in auth.db. */
export class Accounts {
  readonly history: ReviewHistory;
  readonly company: CompanyLogins;
  readonly directory: DirectoryLogins;
  private readonly tries: SignInTries;
  private readonly secret: string;
  /** Cookies count for all ports of a computer, so the name has the port. Browsers accept __Host- only over HTTPS. */
  private readonly cookies: { local: string; secure: string };
  private readonly local: Library;
  private readonly secure: Library;

  private constructor(private readonly db: DatabaseSync, port: number, private readonly mode: AuthMode) {
    this.secret = readState(db, 'secret');
    this.history = new ReviewHistory(db);
    this.tries = new SignInTries(db);
    this.directory = new DirectoryLogins(db, this.tries);
    this.cookies = { local: `swm-${port}`, secure: `__Host-swm-${port}` };
    // People come back to an address with https://, always
    this.company = new CompanyLogins(db, text => this.sign(text), `${this.cookies.secure}-sso`);
    this.local = createLibrary(db, this.secret, this.cookies.local, false);
    this.secure = createLibrary(db, this.secret, this.cookies.secure, true);
  }

  /** Also for --auth-link, while the dashboard runs. Only the dashboard itself may call arrangePeople after this. */
  static async open(port: number, mode: AuthMode): Promise<Accounts> {
    const accounts = new Accounts(openDatabase(), port, mode);
    await (await getMigrations(accounts.local.options)).runMigrations();
    runSteps(accounts.db);
    accounts.db.exec(RENEWED);
    return accounts;
  }

  /** There is always somebody. After Accounts, a password alone is for one admin, and nothing of the others may stay. */
  arrangePeople(): void {
    this.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM user LIMIT 1').get() === undefined) this.addPerson({ name: '', username: FIRST_USERNAME }, 'admin');
      const before = readState(this.db, 'people');
      // Somebody without a name cannot use an account, so the link asks for both again
      if (this.mode === 'accounts' && before === 'password') this.db.exec("DELETE FROM account WHERE userId IN (SELECT id FROM user WHERE name = '')");
      if (this.mode === 'password' && before === 'accounts') {
        const { id, name } = this.db.prepare(`SELECT user.id, user.name FROM user LEFT JOIN account ON account.userId = user.id
          WHERE role = 'admin' AND method = 'local' ORDER BY password IS NULL, user.createdAt LIMIT 1`).get()!;
        const { changes } = this.db.prepare('DELETE FROM user WHERE id <> ?').run(id);
        this.db.exec('DELETE FROM session; DELETE FROM link; DELETE FROM token; DELETE FROM sign_in_method');
        console.error(`Login: one password from now on${name ? `, the one of ${name}` : ''}. ${changes} other people were removed, and all access tokens.`);
      }
      this.db.prepare("UPDATE state SET value = ? WHERE key = 'people'").run(this.mode);
    });
  }

  private transaction<T>(task: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = task();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.directory.close();
    this.db.close();
  }

  /** With the secret, so a change of the mode ends links too. */
  private hashLink(code: string): string {
    return this.sign(`link ${code}`);
  }

  private sign(text: string): string {
    return createHmac('sha256', this.secret).update(text).digest('base64url');
  }

  /** Nobody can sign in yet, so only a link gets somebody in. */
  needsSetup(): boolean {
    return this.db.prepare('SELECT 1 FROM account WHERE password IS NOT NULL LIMIT 1').get() === undefined;
  }

  /** The sign-in page shows these, and asks for what they need. */
  getMethods(): ({ method: 'local'; asksUsername: boolean } | { method: 'sso'; name: string; address?: string } | { method: 'ad' })[] {
    const company = this.company.current?.settings;
    return [
      { method: 'local', asksUsername: this.mode === 'accounts' },
      ...(company ? [{ method: 'sso' as const, name: company.name, address: this.company.hasMoved(company) ? undefined : company.address }] : []),
      ...(this.directory.current ? [{ method: 'ad' as const }] : [])
    ];
  }

  /** The code of a link that sets the password. It works once, and only the newest one of a person. Only its hash is stored. */
  private addLink(userId: string, lifetime: number): { code: string; expiresAt: string } {
    const code = newCode();
    const expiresAt = Date.now() + lifetime;
    this.db.prepare('DELETE FROM link WHERE userId = ? OR expiresAt <= ?').run(userId, Date.now());
    this.db.prepare('INSERT INTO link (hash, userId, expiresAt) VALUES (?, ?, ?)').run(this.hashLink(code), userId, expiresAt);
    return { code, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** For somebody at this computer: the first admin, or a person who cannot sign in. */
  createLink(username?: string): { code: string; purpose: string } {
    const people = this.listPeople().filter(({ method }) => method === 'local');
    const only = this.mode === 'password' || this.needsSetup() ? people[0]! : undefined;
    if (only && username) throw new Error(`There is only one person, so leave out the name "${username}".`);
    const person = only ?? people.find(known => known.username === username?.toLowerCase());
    if (!person) throw new Error(`Say whose password it is: --auth-link <username>. The usernames are: ${people.map(known => known.username).join(', ')}`);
    const purpose = this.mode === 'password' ? 'set the password' : only ? 'create the first account' : `set the password of ${person.username}`;
    return { code: this.addLink(person.id, LINK_MS).code, purpose };
  }

  private findLink(code: string): { userId: string; name: string; username: string; expiresAt: number } {
    const link = this.db.prepare(`SELECT user.id AS userId, user.name, user.username, expiresAt FROM link JOIN user ON user.id = link.userId
      WHERE hash = ? AND expiresAt > ?`).get(this.hashLink(code), Date.now());
    if (!link) throw new UserError('This link no longer works. It was used already, or it is too old.', 410);
    return link as unknown as { userId: string; name: string; username: string; expiresAt: number };
  }

  /** Whose password the link sets. Null while that person has to choose a name. */
  describeLink(code: string): { person: Partial<Identity> | null; expiresAt: string } {
    const { name, username, expiresAt } = this.findLink(code);
    return { person: this.mode === 'password' ? {} : name ? { name, username } : null, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** Sets the password and signs in. Returns the cookies. */
  async useLink(code: string, password: string, isSecure: boolean, identity?: Identity): Promise<SignedIn> {
    // Hashing a password takes a while, so nobody gets it for free
    if (!this.describeLink(code).person && !identity) throw new UserError('Choose a name and a username.');
    const hash = await this.hashPassword(password);
    return this.exclusive(async () => {
      // Another browser can have used the link in the meantime
      const { userId, name } = this.findLink(code);
      if (!name && this.mode === 'accounts') this.db.prepare('UPDATE user SET name = ?, username = ?, displayUsername = ? WHERE id = ?').run(identity!.name, identity!.username.toLowerCase(), identity!.username, userId);
      return this.setPassword(userId, password, hash, isSecure);
    });
  }

  async changePassword(userId: string, current: string, password: string, cookieHeader: string | undefined, isLocal: boolean, isSecure: boolean): Promise<SignedIn> {
    return this.exclusive(async () => {
      // This may have waited behind a sign-out
      const before = await this.findSession(cookieHeader, isLocal);
      if (!before) throw new UserError('Sign in first.', 401);
      await this.confirm(userId, current, cookieHeader);
      const signedIn = await this.setPassword(userId, password, await this.hashPassword(password), isSecure);
      // The only one, because all others have just ended
      const id = String(this.db.prepare('SELECT id FROM session WHERE userId = ?').get(userId)!.id);
      this.db.prepare('DELETE FROM renewed WHERE until <= ?').run(Date.now());
      for (const key of [hashOf(this.findCookie(cookieHeader, isLocal)!.value), before.session.id]) this.db.prepare('INSERT INTO renewed (before, session, until) VALUES (?, ?, ?)').run(key, id, Date.now() + RENEWED_MS);
      return signedIn;
    });
  }

  private async hashPassword(password: string): Promise<string> {
    // The library counts like this, and would refuse the password when it is too late
    if (password.length > MAX_PASSWORD_LENGTH) throw new UserError('This password is too long.');
    return (await this.local.$context).password.hash(password);
  }

  /** One after another. A sign-in that has checked the old password must not get a session after the others have ended. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    return runExclusive('sign-in', task);
  }

  /** Ends the sessions, links and waits of that person, and signs in here. */
  private async setPassword(userId: string, password: string, hash: string, isSecure: boolean): Promise<SignedIn> {
    const { internalAdapter } = await this.local.$context;
    const username = this.getPerson(userId).username;
    this.db.prepare('DELETE FROM link WHERE userId = ?').run(userId);
    if (await internalAdapter.findCredentialAccount(userId)) await internalAdapter.updatePassword(userId, hash);
    else await internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: hash });
    await internalAdapter.deleteUserSessions(userId);
    this.tries.forget(`local ${username}`);
    const session = await this.startSession(username, password, isSecure);
    assert(session, 'The password was just set');
    return session;
  }

  /** `username` is empty when only a password is asked for. */
  async signIn(username: string, password: string, cookieHeader: string | undefined, isSecure: boolean): Promise<SignedIn> {
    const name = this.mode === 'password' ? this.listPeople()[0]!.username : username.toLowerCase();
    if (!name) throw new UserError('The username is missing.');
    // The same words, count and work for a name that nobody has, so that nobody can find out which ones exist
    const session = await this.tries.run({ [this.toTryKey(name, cookieHeader)]: LOCAL_TRIES }, () => this.exclusive(() => this.startSession(name, password, isSecure)));
    if (!session) throw new UserError('Wrong username or password.', 401);
    return session;
  }

  /** A stranger who guesses must not lock out a browser that this person signed in with before. */
  private toTryKey(username: string, cookieHeader: string | undefined): string {
    const device = this.findDevice(cookieHeader);
    const isKnown = device && this.db.prepare('SELECT 1 FROM user WHERE id = ? AND username = ?').get(device.userId, username) !== undefined;
    return `local ${username}${isKnown ? ` on ${device.id}` : ''}`;
  }

  /** Somebody may have found an open tab. Counts like a sign-in. */
  private async confirm(userId: string, password: string, cookieHeader: string | undefined): Promise<void> {
    const { username } = this.getPerson(userId);
    const isRight = await this.tries.run({ [this.toTryKey(username, cookieHeader)]: LOCAL_TRIES }, async () => await this.isPassword(username, password) || null);
    if (!isRight) throw new UserError('Wrong password.', 401);
  }

  /** Takes equally long without an account or a password, which the library does not. */
  private async isPassword(username: string, password: string): Promise<boolean> {
    const library = await this.local.$context;
    const account = this.db.prepare("SELECT password FROM account JOIN user ON user.id = account.userId WHERE username = ? AND user.method = 'local' AND password IS NOT NULL").get(username);
    if (account) return library.password.verify({ hash: String(account.password), password });
    await library.password.hash(password);
    return false;
  }

  /** Null for a wrong password. */
  private async startSession(username: string, password: string, isSecure: boolean): Promise<SignedIn | null> {
    if (!await this.isPassword(username, password)) return null;
    const userId = String(this.db.prepare('SELECT id FROM user WHERE username = ?').get(username)!.id);
    return this.openOnDevice(userId, isSecure);
  }

  /** Also remembers the browser, for the next time. */
  private async openOnDevice(userId: string, isSecure: boolean): Promise<SignedIn> {
    const { person, cookies } = await this.openSession(userId, isSecure);
    const device = `${randomUUID()}.${userId}`;
    cookies.push(`${this.deviceCookie(isSecure)}=${device}.${this.signDevice(device, userId)}; Max-Age=${DEVICE_SECONDS}; Path=/; HttpOnly; SameSite=Strict${isSecure ? '; Secure' : ''}`);
    return { person, cookies };
  }

  /** For somebody who has just shown who it is. */
  private async openSession(userId: string, isSecure: boolean): Promise<SignedIn> {
    const { headers } = await (isSecure ? this.secure : this.local).api.signInAs({ body: { userId }, returnHeaders: true });
    this.db.prepare('UPDATE user SET lastSignInAt = ? WHERE id = ?').run(new Date().toISOString(), userId);
    const user = this.db.prepare('SELECT id, name, username, role FROM user WHERE id = ?').get(userId);
    return { person: this.toPerson(user as unknown as Person), cookies: headers.getSetCookie() };
  }

  private deviceCookie(isSecure: boolean): string {
    return `${isSecure ? this.cookies.secure : this.cookies.local}-device`;
  }

  /** With the password, so that a new one ends it. */
  private signDevice(device: string, userId: string): string {
    const account = this.db.prepare('SELECT password FROM account WHERE userId = ? AND password IS NOT NULL UNION SELECT passwordSetAt FROM directory_person WHERE userId = ?').get(userId, userId);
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
    const session = await this.findSession(cookieHeader, isLocal);
    return session ? this.toPerson(session.user as typeof session.user & { username: string }) : null;
  }

  private async findSession(cookieHeader: string | undefined, isLocal: boolean) {
    return this.findCookie(cookieHeader, isLocal)?.library.api.getSession({ headers: new Headers({ cookie: cookieHeader! }) });
  }

  private findCookie(cookieHeader: string | undefined, isLocal: boolean): { library: Library; value: string } | undefined {
    const cookies = parseCookies(cookieHeader ?? '');
    const [secure, local] = [cookies.get(this.cookies.secure), isLocal ? cookies.get(this.cookies.local) : undefined];
    if (secure !== undefined) return { library: this.secure, value: secure };
    return local === undefined ? undefined : { library: this.local, value: local };
  }

  private toPerson({ id, name, username, role }: Omit<Person, 'role'> & { role: string }): Person {
    const known = ROLES.find(known => known === role);
    assert(known, `auth.db has an unknown role: ${role}`);
    return { id, name, username, role: known };
  }

  /**
   * When somebody signs out, or signs in over another session in the same browser. Tabs that still show the person
   * before then ask again who is signed in. Returns the cookies that delete those of the session.
   */
  async endSession(cookieHeader: string | undefined, isLocal: boolean): Promise<string[]> {
    return this.exclusive(async () => {
      const cookie = this.findCookie(cookieHeader, isLocal);
      if (!cookie) return [];
      this.deleteSession(this.findRenewed(hashOf(cookie.value)));
      return (await cookie.library.api.signOut({ headers: new Headers({ cookie: cookieHeader! }), returnHeaders: true })).headers.getSetCookie();
    });
  }

  /** Also those that came after it. */
  private deleteSession(id: string | undefined): void {
    if (!id) return;
    this.db.prepare('DELETE FROM session WHERE id = ?').run(id);
    this.deleteSession(this.findRenewed(id));
  }

  private findRenewed(before: string): string | undefined {
    return this.db.prepare('SELECT session FROM renewed WHERE before = ? AND until > ?').get(before, Date.now())?.session as string | undefined;
  }

  listPeople(): Account[] {
    const company = this.company.read();
    const directory = this.directory.read();
    const people = this.db.prepare(`SELECT user.id, user.name, username, user.method, role, lastSignInAt, password IS NOT NULL AS hasPassword, providerId,
      (SELECT MAX(expiresAt) FROM link WHERE link.userId = user.id AND expiresAt > ?) AS linkExpiresAt
      FROM user LEFT JOIN account ON account.userId = user.id ORDER BY user.createdAt`).all(Date.now()) as unknown as (Omit<Account, 'hasPassword' | 'linkExpiresAt' | 'roleByHand' | 'isOld'> & { hasPassword: number; linkExpiresAt: number | null; providerId: string | null })[];
    return people.map(({ hasPassword, linkExpiresAt, providerId: of, ...person }) => {
      const isOld = person.method === 'sso' ? !company || of !== providerId(company.settings) : person.method === 'ad' && (!directory || of !== directoryId(directory.settings));
      return {
        ...person, isOld, hasPassword: hasPassword === 1, linkExpiresAt: linkExpiresAt === null ? null : new Date(linkExpiresAt).toISOString(),
        roleByHand: person.method === 'local' || person.method === 'sso' && !isOld && person.role !== 'blocked' && rolesByHand(company!.settings)
      };
    });
  }

  private addPerson({ name, username }: Identity, role: Role): string {
    const id = randomUUID();
    const now = new Date().toISOString();
    // The library wants an email address, and names below .invalid never exist
    const { changes } = this.db.prepare(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, username, displayUsername, role, method)
      VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, 'local') ON CONFLICT DO NOTHING`).run(id, name, `${id}@local.invalid`, now, now, username.toLowerCase(), username, role);
    if (changes === 0) throw new UserError('Somebody has this username already.', 409);
    return id;
  }

  /**
   * Every change of who may do what goes through here, in one transaction, so that two admins cannot remove each
   * other. One admin with a password always stays, or nobody could get in when another way to sign in breaks.
   */
  private changePeople<T>(adminId: string, change: () => T): Promise<T> {
    return this.exclusive(async () => this.changeNow(() => {
      const admin = this.db.prepare("SELECT 1 FROM user WHERE id = ? AND role = 'admin'").get(adminId);
      if (!admin) throw new UserError('Your role does not allow this.', 403);
      return change();
    }));
  }

  /** Only inside `exclusive`. Without an admin when somebody signs in and the groups have changed. */
  private changeNow<T>(change: () => T): T {
    return this.transaction(() => {
      const result = change();
      const stays = this.db.prepare("SELECT 1 FROM user JOIN account ON account.userId = user.id WHERE role = 'admin' AND user.method = 'local' AND password IS NOT NULL LIMIT 1").get();
      if (!stays) throw new UserError('One admin with a password must stay.', 409);
      return result;
    });
  }

  /**
   * Whatever gets somebody in, gives a role that may decide, changes an admin or outlives the session needs to know
   * that it is really this person. A session alone could be stolen.
   */
  private async confirmFor(needed: boolean, userId: string, { password, confirmation }: Proof, cookieHeader: string | undefined): Promise<void> {
    if (!needed) return;
    const { method } = this.getPerson(userId);
    if (method === 'sso') return this.company.useConfirmation(userId, confirmation);
    if (!password) throw new UserError('Enter your own password for this.', 401);
    if (method === 'ad') {
      const { accountId } = this.db.prepare('SELECT accountId FROM account WHERE userId = ?').get(userId)!;
      const found = await this.askDirectory({ id: String(accountId) }, password, cookieHeader);
      // The role can have changed since the last check
      await this.exclusive(async () => this.changeNow(() => this.updateFromDirectory(found)));
      return;
    }
    await this.confirm(userId, password, cookieHeader);
  }

  getPerson(id: string): Identity & { role: Standing; method: SignInMethod } {
    const person = this.db.prepare('SELECT name, username, role, method FROM user WHERE id = ?').get(id);
    if (!person) throw new UserError('This person was removed.', 404);
    return person as unknown as Identity & { role: Standing; method: SignInMethod };
  }

  private isAdmin(id: string): boolean {
    return this.getPerson(id).role === 'admin';
  }

  /** Checking a password takes a moment. */
  private checkStillConfirmed(isConfirmed: boolean, id: string): void {
    if (!isConfirmed && this.isAdmin(id)) throw new UserError('This person is an admin now. Try again.', 423);
  }

  async invite(adminId: string, identity: Identity, role: Role, proof: Proof, cookieHeader: string | undefined): Promise<Identity & { code: string; expiresAt: string }> {
    await this.confirmFor(true, adminId, proof, cookieHeader);
    return this.changePeople(adminId, () => ({ ...identity, ...this.addLink(this.addPerson(identity, role), INVITATION_MS) }));
  }

  /** For somebody who lost the invitation or forgot the password. */
  async inviteAgain(adminId: string, id: string, proof: Proof, cookieHeader: string | undefined): Promise<Identity & { code: string; expiresAt: string }> {
    await this.confirmFor(true, adminId, proof, cookieHeader);
    return this.changePeople(adminId, () => {
      const { name, username, method } = this.getPerson(id);
      if (method !== 'local') throw new UserError('This person has no password here.', 409);
      return { name, username, ...this.addLink(id, INVITATION_MS) };
    });
  }

  async setRole(adminId: string, id: string, role: Role, proof: Proof, cookieHeader: string | undefined): Promise<Identity> {
    const isConfirmed = role !== 'viewer' || ['admin', 'none'].includes(this.getPerson(id).role);
    await this.confirmFor(isConfirmed, adminId, proof, cookieHeader);
    return this.changePeople(adminId, () => {
      this.checkStillConfirmed(isConfirmed, id);
      const person = this.getPerson(id);
      if (!this.listPeople().find(known => known.id === id)!.roleByHand) throw new UserError('The groups of the company decide the role of this person.', 409);
      this.db.prepare('UPDATE user SET role = ? WHERE id = ?').run(role, id);
      // A link from before did not need the password, and would now get somebody in as an admin
      if (role === 'admin') this.db.prepare('DELETE FROM link WHERE userId = ?').run(id);
      return person;
    });
  }

  /**
   * Sessions, tokens and links go with the person. What they decided stays. Somebody from the company could come
   * straight back, so the identity stays blocked until an admin allows it again.
   */
  async remove(adminId: string, id: string, proof: Proof, cookieHeader: string | undefined): Promise<Identity> {
    const isConfirmed = this.isAdmin(id);
    await this.confirmFor(isConfirmed, adminId, proof, cookieHeader);
    return this.changePeople(adminId, () => {
      this.checkStillConfirmed(isConfirmed, id);
      const person = this.getPerson(id);
      if (person.role === 'blocked') throw new UserError('This person was removed already.', 410);
      if (person.method !== 'local') {
        const { providerId, accountId } = this.db.prepare('SELECT providerId, accountId FROM account WHERE userId = ?').get(id)!;
        const old = this.listPeople().filter(({ isOld }) => isOld).map(known => known.id);
        // The same person can be there twice, such as from when the provider was set up as another kind
        for (const { id: same } of person.method === 'sso' ? this.findEverywhere(String(providerId).split(' ')[1]!, [String(accountId)]) : [{ id }]) {
          if (!old.includes(same)) this.checkStillConfirmed(isConfirmed, same);
          for (const table of ['session', 'token', 'person_groups', 'directory_person']) this.db.prepare(`DELETE FROM ${table} WHERE userId = ?`).run(same);
        }
        this.db.prepare("UPDATE user SET role = 'blocked' WHERE id = ?").run(id);
      } else this.db.prepare('DELETE FROM user WHERE id = ?').run(id);
      return person;
    });
  }

  /** Forgets somebody who was removed, so that the company decides again. */
  async allowAgain(adminId: string, id: string, proof: Proof, cookieHeader: string | undefined): Promise<Identity> {
    await this.confirmFor(true, adminId, proof, cookieHeader);
    return this.changePeople(adminId, () => {
      const person = this.getPerson(id);
      if (person.role !== 'blocked') throw new UserError('This person was not removed.', 409);
      this.db.prepare('DELETE FROM user WHERE id = ?').run(id);
      return person;
    });
  }

  /** Turns the company login on, or changes it, with what this admin has tested. */
  async setUpCompany(adminId: string, { tested, roles }: { tested?: string; roles: GroupRole[] }, proof: Proof, cookieHeader: string | undefined): Promise<void> {
    await this.confirmFor(true, adminId, proof, cookieHeader);
    await this.changePeople(adminId, () => {
      const { settings, secret } = this.company.choose(adminId, tested);
      const byHand = rolesByHand(settings);
      if (byHand === roles.length > 0) throw new UserError(byHand ? 'This provider sends no groups.' : 'Add at least one group.');
      const provider = providerId(settings);
      const before = this.company.read()?.settings;
      // The names from another provider or another claim mean something else
      if (!before || providerId(before) !== provider || before.claim !== settings.claim) this.db.exec("UPDATE person_groups SET names = '[]'");
      this.company.save({ settings: { ...settings, roles }, secret });
      // Nobody is the same person at another provider
      this.db.prepare("DELETE FROM session WHERE userId IN (SELECT userId FROM account WHERE providerId LIKE 'sso %' AND providerId <> ?)").run(provider);
      if (byHand) return;
      this.applyRoles(provider, roles);
    });
  }

  /** New roles count at once, with the groups from the last time that somebody asked about them. */
  private applyRoles(provider: string, roles: readonly GroupRole[]): void {
    const people = this.db.prepare("SELECT user.id, names FROM user JOIN account ON account.userId = user.id JOIN person_groups ON person_groups.userId = user.id WHERE providerId = ? AND role <> 'blocked'").all(provider);
    for (const { id, names } of people) this.setCompanyRole(String(id), findRole(roles, JSON.parse(String(names)) as string[])?.role ?? 'none');
  }

  /** Asks a provider about itself. An open tab is enough only for the one that is on. */
  async testCompany(adminId: string, connection: Connection, secret: string | undefined, address: string, proof: Proof, cookieHeader: string | undefined) {
    await this.confirmFor(this.company.current?.settings.issuer !== connection.issuer, adminId, proof, cookieHeader);
    return this.company.test(adminId, connection, secret, address);
  }

  /** Ends the sessions and pauses the tokens. Nobody is removed, so everybody can go on when it is on again. */
  async turnCompanyOff(adminId: string, proof: Proof, cookieHeader: string | undefined): Promise<void> {
    await this.confirmFor(true, adminId, proof, cookieHeader);
    await this.changePeople(adminId, () => {
      this.company.turnOff();
      this.endSessions('sso');
    });
  }

  /** Who loses access when it is turned off. */
  countPeople(method: 'sso' | 'ad'): { people: number; tokens: number } {
    const [company, directory] = [this.company.read(), this.directory.read()];
    const provider = method === 'sso' ? company && providerId(company.settings) : directory && directoryId(directory.settings);
    const count = (from: string) => Number(this.db.prepare(`SELECT COUNT(*) AS n FROM ${from} JOIN account ON account.userId = user.id WHERE providerId = ? AND role NOT IN ('none', 'blocked')`).get(provider ?? '')!.n);
    return { people: count('user'), tokens: count('token JOIN user ON user.id = token.userId') };
  }

  private setCompanyRole(id: string, role: Role | 'none'): void {
    this.db.prepare('UPDATE user SET role = ? WHERE id = ?').run(role, id);
    if (role === 'none') this.db.prepare('DELETE FROM session WHERE userId = ?').run(id);
  }

  /** Where to send a browser that goes to the company login, and the cookie for the way back. */
  async startCompanyLogin(start: Start, cookieHeader: string | undefined): Promise<{ url: string; cookie: string }> {
    const [session, next] = await this.exclusive(async () => [await this.findSession(cookieHeader, false), this.findRenewed(hashOf(this.findCookie(cookieHeader, false)?.value ?? ''))]);
    // The provider sends people back to the public address, where a session of localhost does not count
    if (!session && start.purpose !== 'sign-in') throw new UserError('Open the dashboard on its public address for this.', 409);
    return this.company.start(start, session?.user.id, session?.session.id ?? next);
  }

  /** What a browser brings back from there. Returns the page that it goes to next. */
  async finishCompanyLogin(answer: { state?: string; code?: string; iss?: string; error?: string }, cookieHeader: string | undefined): Promise<{ to: string; cookies: string[]; person?: Person; about: string }> {
    const cookies = [this.company.endCookie];
    const flow = this.company.readFlow(cookieHeader, answer.state);
    if (!flow) return { to: '/sign-in#expired', cookies, about: 'expired' };
    const { purpose } = flow;
    try {
      const returned = await this.company.finish(flow, answer);
      if (purpose === 'test') {
        this.company.recordTry(flow, { identity: returned.identity, knowsTime: this.company.isFresh(flow, returned.identity) });
        return { to: '/signed-in#tried', cookies, about: purpose };
      }
      const { person, cookies: session } = await this.exclusive(async () => {
        const userId = this.admit(returned);
        if (purpose === 'sign-in') {
          // Its cookie does not come along from another site, so the one who started remembers it
          this.deleteSession(flow.session);
          return this.openSession(userId, true);
        }
        return { person: this.toPerson({ id: userId, ...this.getPerson(userId) }), cookies: [] };
      });
      return { to: purpose === 'sign-in' ? flow.to : `/signed-in#confirmation=${this.company.confirm(person.id)}`, cookies: [...cookies, ...session], person, about: purpose };
    } catch (error) {
      const problem = this.company.explain(error);
      if (purpose === 'test') this.company.recordTry(flow, { problem });
      return { to: purpose === 'sign-in' ? `/sign-in#${problem}` : purpose === 'test' ? '/signed-in#tried' : `/signed-in#problem=${problem}`, cookies, about: `${purpose}: ${problem}` };
    }
  }

  /** Everybody with one of these IDs at this provider, also from when it was set up as another kind or for another domain. */
  private findEverywhere(issuer: string, ids: string[]): { id: string; role: Standing }[] {
    return this.db.prepare(`SELECT user.id, role FROM user JOIN account ON account.userId = user.id
      WHERE instr(providerId || ' ', ? || ' ') = 1 AND accountId IN (SELECT value FROM json_each(?))`).all(`sso ${issuer}`, JSON.stringify(ids)) as unknown as { id: string; role: Standing }[];
  }

  /** Reads the role from the groups, and finds or adds the person, by the ID at the provider and never by a name or an email address. */
  private admit({ flow, login, identity }: Returned): string {
    const { current } = this.company;
    const provider = providerId(login.settings);
    if (!current || providerId(current.settings) !== provider) throw new SignInProblem('expired', 'The company login was changed in the meantime');
    const byHand = rolesByHand(current.settings);
    const known = this.db.prepare('SELECT user.id, role FROM user JOIN account ON account.userId = user.id WHERE providerId = ? AND accountId = ?').get(provider, identity.subject) as { id: string; role: Standing } | undefined;
    if (flow.purpose === 'confirm') {
      if (known?.id !== flow.userId) throw new SignInProblem('other-person');
      if (!this.company.isFresh(flow, identity)) throw new SignInProblem('not-fresh');
    }
    if (this.findEverywhere(current.settings.issuer, identity.ids).some(({ role }) => role === 'blocked')) throw new SignInProblem('no-access', 'This person was removed');
    const role = byHand ? known?.role ?? 'none' : findRole(current.settings.roles, identity.groups)?.role ?? 'none';
    const problem = role !== 'none' ? undefined : new SignInProblem(byHand ? 'waiting' : 'no-access');
    // Nobody can do anything about a stranger without a group, so that one is not in the list
    if (problem && !byHand && !known) throw problem;
    const id = this.changeNow(() => {
      const id = this.savePerson('sso', provider, identity, role as Role | 'none', known?.id);
      this.db.prepare('UPDATE user SET lastSignInAt = ? WHERE id = ?').run(new Date().toISOString(), id);
      return id;
    });
    // After the change, because somebody who left all groups loses the open sessions too
    if (problem) throw problem;
    return id;
  }

  /** Adds somebody from the company, or updates what is known about them. Only inside `changeNow`. */
  private savePerson(method: 'sso' | 'ad', provider: string, { subject, login, name, groups }: { subject: string; login: string; name: string; groups: readonly string[] }, role: Role | 'none', known?: string): string {
    const id = known ?? randomUUID();
    const now = new Date().toISOString();
    // No local account can have this name, because of the colon. The ID at the end is there when two people have the same.
    const plain = `${method}:${login.toLowerCase()}`;
    const username = this.db.prepare('SELECT 1 FROM user WHERE username = ? AND id <> ?').get(plain, id) ? `${plain}#${id.slice(0, 8)}` : plain;
    if (!known) {
      this.db.prepare(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, username, displayUsername, role, method)
        VALUES (?, ?, ?, 0, ?, ?, ?, ?, 'none', ?)`).run(id, name, `${id}@${method}.invalid`, now, now, username, username, method);
      this.db.prepare('INSERT INTO account (id, providerId, accountId, userId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), provider, subject, id, now, now);
    }
    this.db.prepare('UPDATE user SET name = ?, username = ?, displayUsername = ? WHERE id = ?').run(name, username, username, id);
    this.db.prepare('INSERT INTO person_groups (userId, names) VALUES (?, ?) ON CONFLICT (userId) DO UPDATE SET names = excluded.names').run(id, JSON.stringify(groups));
    this.setCompanyRole(id, role);
    return id;
  }

  /** Who it is in the Active Directory that is on, after their password was checked there and nowhere else. */
  private async askDirectory(who: { id: string } | { login: string }, password: string, cookieHeader: string | undefined): Promise<FromDirectory> {
    const began = Date.now();
    try {
      const login = this.directory.current;
      if (!login) throw new UserError('Active Directory is off.', 409);
      const provider = directoryId(login.settings);
      const device = this.findDevice(cookieHeader);
      const known = device && this.db.prepare("SELECT accountId FROM account JOIN user ON user.id = account.userId WHERE userId = ? AND providerId = ? AND role NOT IN ('none', 'blocked')").get(device.userId, provider)?.accountId;
      return await this.directory.limitStrangers(!known, () => this.directory.report(() => this.directory.use(login, async controller => {
        const { person, lock } = await this.findInDirectory(controller, who);
        const key = `ad ${person?.id ?? `? ${JSON.stringify(who).toLowerCase()}`}`;
        const toRules = (key: string, lock: LockRule) => {
          const tries = Math.min(lock.tries, login.settings.maxTries ?? lock.tries);
          return { [key]: toRule(tries, lock), ...(known !== person?.id || !person ? { [`${key} new`]: toRule(Math.ceil(tries / 2), lock) } : {}) };
        };
        // Windows forgets its own count only when somebody gets in
        const settle = (answer: string) => answer === 'right' ? 'forget' as const : 'undo' as const;
        const check = async () => {
          if (!person || !lock?.tries || password.includes('\0') || this.toDirectoryRole(login.settings, person) === 'none' || this.findFromDirectory(login.settings, person.id)?.role === 'blocked') return null;
          const send = async () => {
            const answer = await controller.checkPassword(person, password);
            return answer === 'wrong' ? null : answer;
          };
          // A rule of their own counts besides, and looks like a wrong password, or strangers would learn who has one
          return !person.ownRule ? send() : this.tries.run(toRules(`${key} own`, lock), send, settle).catch(error => {
            if (error instanceof TooManyTries) return null;
            throw error;
          });
        };
        // The same words, count and time for everybody who cannot get in, also for names that nobody has
        const answer = await this.tries.run(toRules(key, controller.domain.lock), check, settle);
        if (!answer) throw new UserError('Wrong username or password, or no access.', 401);
        if (answer === 'must-change') throw new UserError('This Windows password has expired. Change it in Windows first.', 428);
        return { provider, person: person! };
      })));
    } catch (error) {
      await sleep(Math.max(0, began + REFUSAL_MS - Date.now()));
      throw error;
    }
  }

  /** Somebody whom the service account may not read looks like nobody, so that strangers learn nothing about special accounts. */
  private async findInDirectory(controller: DomainController, who: { id: string } | { login: string }): Promise<{ person?: DirectoryPerson; lock?: LockRule }> {
    try {
      const id = 'id' in who ? who.id : await controller.findPerson(who.login);
      const person = id && await controller.readPerson(id);
      // Windows also finds other spellings of a name, such as with a space at the end
      if (!person || 'login' in who && person.login.toLowerCase() !== who.login.toLowerCase()) return { lock: controller.domain.lock };
      return { person, lock: await controller.readLockRule(person) };
    } catch (error) {
      if (!(error instanceof DirectoryError && error.problem === 'unreadable')) throw error;
      console.error(`Active Directory: somebody cannot sign in. ${error.message}`);
      return { lock: controller.domain.lock };
    }
  }

  async signInWithDirectory(username: string, password: string, cookieHeader: string | undefined, isSecure: boolean): Promise<SignedIn> {
    if (/[@\\]/.test(username)) throw new UserError('Enter only the Windows username, without @ or \\.');
    const found = await this.askDirectory({ login: username }, password, cookieHeader);
    return this.exclusive(async () => {
      const userId = this.changeNow(() => this.updateFromDirectory(found));
      if (!userId) throw new UserError('Active Directory was changed in the meantime. Try again.', 401);
      return this.openOnDevice(userId, isSecure);
    });
  }

  private findFromDirectory(settings: DirectorySettings, id: string): { id: string; role: Standing } | undefined {
    return this.db.prepare('SELECT user.id, role FROM user JOIN account ON account.userId = user.id WHERE providerId = ? AND accountId = ?').get(directoryId(settings), id) as { id: string; role: Standing } | undefined;
  }

  private toDirectoryRole({ roles }: Pick<DirectorySettings, 'roles'>, { standing, groups }: DirectoryPerson): Role | 'none' {
    return standing === 'ok' ? findRole(roles, groups)?.role ?? 'none' : 'none';
  }

  /**
   * What Active Directory says about somebody now. Without access, or after a new password, everything from before ends.
   * Returns who may come in. Only inside `changeNow`.
   */
  private updateFromDirectory({ provider, person }: FromDirectory): string | undefined {
    const settings = this.directory.current?.settings;
    // Another domain can have been set up since somebody asked
    if (!settings || directoryId(settings) !== provider) return undefined;
    const known = this.findFromDirectory(settings, person.id);
    const role = this.toDirectoryRole(settings, person);
    if (known ? known.role === 'blocked' : role === 'none') return undefined;
    const id = this.savePerson('ad', provider, { ...person, subject: person.id }, role, known?.id);
    const before = this.db.prepare('SELECT passwordSetAt FROM directory_person WHERE userId = ?').get(id)?.passwordSetAt;
    if (role === 'none' || before !== person.passwordSetAt) this.endAccess(id);
    this.db.prepare('INSERT INTO directory_person (userId, passwordSetAt, checkedAt) VALUES (?, ?, ?) ON CONFLICT (userId) DO UPDATE SET passwordSetAt = excluded.passwordSetAt, checkedAt = excluded.checkedAt').run(id, person.passwordSetAt, Date.now());
    return role === 'none' ? undefined : id;
  }

  private endAccess(id: string): void {
    for (const table of ['session', 'token']) this.db.prepare(`DELETE FROM ${table} WHERE userId = ?`).run(id);
  }

  /** Only the dashboard itself calls this. Nobody tells it when somebody leaves, so it asks. */
  watchDirectory(): void {
    const login = this.directory.read();
    if (login?.isOn && this.directory.isOnQuickTunnel) {
      console.error('Nobody can sign in with Active Directory while SPEC_WORKFLOW_ALLOWED_HOSTS has a name of a quick tunnel, because anybody can open one.');
      this.endSessions('ad');
    }
    this.directory.watch(() => this.checkDirectory());
  }

  private async checkDirectory(): Promise<void> {
    const login = this.directory.current!;
    await this.directory.use(login, async controller => {
      const names = await controller.readGroups(login.settings.roles.map(({ group }) => group));
      const people = this.db.prepare(`SELECT user.id, accountId FROM user JOIN account ON account.userId = user.id WHERE providerId = ?
        AND (EXISTS (SELECT 1 FROM session WHERE userId = user.id) OR EXISTS (SELECT 1 FROM token WHERE userId = user.id))`).all(directoryId(login.settings)) as { id: string; accountId: string }[];
      for (const { id, accountId } of people) {
        try {
          const person = await controller.readPerson(accountId);
          await this.exclusive(async () => this.changeNow(() => {
            if (person) return this.updateFromDirectory({ provider: directoryId(login.settings), person });
            this.setCompanyRole(id, 'none');
            this.endAccess(id);
          }));
        } catch (error) {
          // Nothing is known about this one, and the others still count
          if (!(error instanceof DirectoryError && error.problem === 'unreadable')) throw error;
          console.error(`Active Directory: nobody knows whether somebody is still there. ${error.message}`);
        }
      }
      // A group keeps its role under a new name, and the page shows that name
      await this.exclusive(async () => {
        const current = this.directory.current;
        if (current?.settings.domain.id === controller.domain.id) this.directory.save({ ...current, settings: { ...current.settings, domain: controller.domain, roles: current.settings.roles.map(role => ({ ...role, ...names.find(({ group }) => group === role.group) })) } });
      });
      await controller.checkReading();
    });
  }

  private endSessions(method: SignInMethod): void {
    this.db.prepare('DELETE FROM session WHERE userId IN (SELECT id FROM user WHERE method = ?)').run(method);
  }

  /** Turns Active Directory on, or changes it, with what this admin has tested. */
  async setUpDirectory(adminId: string, { tested, roles, maxTries }: { tested?: string; roles: DirectoryRole[]; maxTries: number }, proof: Proof, cookieHeader: string | undefined): Promise<void> {
    if (this.directory.isOnQuickTunnel) throw new UserError('Active Directory does not work with a name of a quick tunnel in SPEC_WORKFLOW_ALLOWED_HOSTS. Anybody can open one, and could try Windows passwords there.', 409);
    await this.confirmFor(true, adminId, proof, cookieHeader);
    await this.changePeople(adminId, () => {
      const { settings, secret } = this.directory.choose(adminId, tested);
      if (roles.length === 0) throw new UserError('Add at least one group.');
      const provider = directoryId(settings);
      this.directory.save({ settings: { ...settings, roles, maxTries }, secret });
      this.directory.forgetTests();
      // Nobody is the same person in another domain
      this.db.prepare("DELETE FROM session WHERE userId IN (SELECT userId FROM account WHERE providerId LIKE 'ad %' AND providerId <> ?)").run(provider);
      this.applyRoles(provider, roles);
    });
    this.directory.checkSoon();
  }

  /** Ends the sessions and pauses the tokens. Nobody is removed, so everybody can go on when it is on again. */
  async turnDirectoryOff(adminId: string, proof: Proof, cookieHeader: string | undefined): Promise<void> {
    await this.confirmFor(true, adminId, proof, cookieHeader);
    await this.changePeople(adminId, () => {
      this.directory.turnOff();
      this.endSessions('ad');
    });
  }

  /** For the page of the admin, without the password of the service account. */
  describeDirectory() {
    const login = this.directory.read();
    const { ca, ...settings } = login?.settings ?? {};
    return { isOn: login?.isOn ?? false, onQuickTunnel: this.directory.isOnQuickTunnel, settings: login && settings, certificate: ca && describeCertificate(ca), ...(login?.isOn && this.directory.trouble), people: this.countPeople('ad') };
  }

  /** An open tab is enough only for the one that is on. Otherwise it could try the passwords of any account. */
  async testDirectory(adminId: string, { certificate, ...given }: { servers: string[]; account: string; secret?: string; certificate?: string }, proof: Proof, cookieHeader: string | undefined) {
    const ca = certificate === undefined ? this.directory.read()?.settings.ca : certificate ? readCertificate(certificate) : undefined;
    const connection = { ...given, ...(ca && { ca }) };
    await this.confirmFor(!this.directory.isCurrent(connection), adminId, proof, cookieHeader);
    // The confirmation can have brought a new role
    if (!this.isAdmin(adminId)) throw new UserError('Your role does not allow this.', 403);
    return this.directory.test(adminId, connection);
  }

  findGroups(adminId: string, name: string, tested: string | undefined): Promise<DirectoryGroup[]> {
    const login = this.directory.choose(adminId, tested);
    return this.directory.report(() => this.directory.use(login, controller => controller.findGroups(name)));
  }

  /** Whether somebody would get in, and why not. Needs no password and signs nobody in. */
  async tryPerson(adminId: string, { username, roles, tested }: { username: string; roles: GroupRole[]; tested?: string }) {
    const login = this.directory.choose(adminId, tested);
    return this.directory.report(() => this.directory.use(login, async controller => {
      const id = await controller.findPerson(username);
      const person = id && await controller.readPerson(id).catch(error => {
        if (error instanceof DirectoryError && error.problem === 'unreadable') return 'unreadable' as const;
        throw error;
      });
      if (person === 'unreadable') return { problem: person };
      if (!person || person.login.toLowerCase() !== username.toLowerCase()) return { problem: 'unknown' as const };
      const { name, standing, isLocked, groups } = person;
      const match = findRole(roles, groups);
      const isBlocked = this.findFromDirectory(login.settings, person.id)?.role === 'blocked';
      const lock = await controller.readLockRule(person);
      const problem = standing !== 'ok' ? standing : !match ? 'no-group' as const : isBlocked ? 'blocked' as const : !lock?.tries ? 'own-rule' as const : isLocked ? 'locked' as const : undefined;
      return { name, problem, match };
    }));
  }


  /** An admin sees those of everybody. */
  listTokens(person: Person): Token[] {
    return this.db.prepare(`SELECT token.id, token.name, hint, token.createdAt, lastUsedAt, user.name AS owner, user.method, providerId, role, lastSignInAt, checkedAt
      FROM token JOIN user ON user.id = token.userId LEFT JOIN account ON account.userId = user.id LEFT JOIN directory_person ON directory_person.userId = user.id
      WHERE user.id = ? OR ? ORDER BY token.createdAt DESC`).all(person.id, Number(hasRole(person, 'admin')))
      .map(({ providerId, role, lastSignInAt, checkedAt, ...token }) => ({ ...token, paused: this.isPaused({ method: token.method, providerId, role, lastSignInAt, checkedAt }) }) as unknown as Token);
  }

  /** Whoever has left the company, or may have left, has no agents here. */
  private isPaused(row: Record<string, unknown>): boolean {
    if (row.method === 'sso') return isPaused(row, this.company.current);
    if (row.method !== 'ad') return false;
    const login = this.directory.current;
    return !login || row.providerId !== directoryId(login.settings) || row.role === 'none' || row.role === 'blocked' || Number(row.checkedAt) < Date.now() - DIRECTORY_MS;
  }

  /** The only time that the token itself is known. It goes on after the session, so whoever asks has to confirm that it is them. */
  async createToken({ id: userId }: Person, name: string, proof: Proof, cookieHeader: string | undefined): Promise<{ token: string } & Token> {
    await this.confirmFor(true, userId, proof, cookieHeader);
    const { role, name: owner, method } = this.getPerson(userId);
    if (role === 'none' || role === 'blocked' || !hasRole({ role }, 'reviewer')) throw new UserError('Your role does not allow this.', 403);
    const token = `swm_${newCode()}`;
    const entry: Token = { id: randomUUID(), name, hint: token.slice(-4), createdAt: new Date().toISOString(), lastUsedAt: null, owner, method, paused: false };
    this.db.prepare('INSERT INTO token (id, hash, hint, userId, name, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entry.id, hashOf(token), entry.hint, userId, name, entry.createdAt);
    return { token, ...entry };
  }

  /** Returns its name. An admin can revoke those of everybody. */
  deleteToken(person: Person, id: string): string {
    const token = this.db.prepare('DELETE FROM token WHERE id = ? AND (userId = ? OR ?) RETURNING name').get(id, person.id, Number(hasRole(person, 'admin')));
    if (!token) throw new UserError('Token not found', 404);
    return String(token.name);
  }

  /** The person behind the token of an agent, with the role they have now. */
  findTokenOwner(authorization: string | undefined): Person & { token: string; isPaused?: true } | null {
    const token = /^Bearer (swm_[\w-]+)$/i.exec(authorization ?? '')?.[1];
    const row = token && this.db.prepare(`SELECT token.id AS tokenId, token.name AS token, token.lastUsedAt, user.id, user.name, user.username, user.role, user.method, lastSignInAt, providerId, checkedAt
      FROM token JOIN user ON user.id = token.userId LEFT JOIN account ON account.userId = user.id LEFT JOIN directory_person ON directory_person.userId = user.id WHERE token.hash = ?`).get(hashOf(token));
    if (!row) return null;
    const { id, name, username, token: agent } = row as unknown as Person & { token: string };
    if (this.isPaused(row)) return { id, name, username, role: 'viewer', token: agent, isPaused: true };
    const now = new Date().toISOString();
    // To the minute is enough, and an agent can make many calls
    if (String(row.lastUsedAt).slice(0, 16) !== now.slice(0, 16)) this.db.prepare('UPDATE token SET lastUsedAt = ? WHERE id = ?').run(now, row.tokenId);
    return { ...this.toPerson(row as unknown as Person), token: agent };
  }
}
