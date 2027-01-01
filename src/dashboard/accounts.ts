import assert from 'assert';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { parseCookies } from 'better-auth/cookies';
import { getMigrations } from 'better-auth/db/migration';
import { username } from 'better-auth/plugins/username';
import { runExclusive } from '../core/atomic-file.js';
import { type AuthMode, hasRole, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type Person, type Role, ROLES, USERNAME } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
import { openDatabase, readState } from './auth-choice.js';
import { ReviewHistory } from './review-history.js';
import { SignInTries, type TryRule } from './sign-in-tries.js';

export interface Token {
  id: string;
  name: string;
  /** The last characters, to tell tokens apart. */
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** Whose agent uses it. */
  owner: string;
}

/** Somebody in the list of people. */
export interface Account {
  id: string;
  name: string;
  username: string;
  role: Role;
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

interface SignedIn {
  person: Person;
  cookies: string[];
}

/** How somebody signed in. The session keeps it, and it decides how long the session lasts. */
const SESSION_SECONDS = { local: 7 * 24 * 60 * 60 };
export type SignInMethod = keyof typeof SESSION_SECONDS;
export const SIGN_IN_METHODS = Object.keys(SESSION_SECONDS) as SignInMethod[];
/** Browsers keep a cookie for 400 days at most. */
const DEVICE_SECONDS = 400 * 24 * 60 * 60;
const LINK_MS = 30 * 60 * 1000;
/** The other person may read the message tomorrow. */
const INVITATION_MS = 24 * 60 * 60 * 1000;
/** For passwords that are checked here. */
const LOCAL_TRIES: TryRule = { free: 5, firstWaitSeconds: 10, maxWaitSeconds: 5 * 60 };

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
   CREATE INDEX review_project ON review (project);`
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
    plugins: [username({ minUsernameLength: 2, usernameValidator: name => USERNAME.test(name) })]
  } satisfies BetterAuthOptions);
}
type Library = ReturnType<typeof createLibrary>;

interface Device {
  id: string;
  userId: string;
}

/** The people who may use the dashboard, with their passwords, sessions, links and tokens, in auth.db. */
export class Accounts {
  readonly history: ReviewHistory;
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
    this.cookies = { local: `swm-${port}`, secure: `__Host-swm-${port}` };
    this.local = createLibrary(db, this.secret, this.cookies.local, false);
    this.secure = createLibrary(db, this.secret, this.cookies.secure, true);
  }

  /** Also for --auth-link, while the dashboard runs. Only the dashboard itself may call arrangePeople after this. */
  static async open(port: number, mode: AuthMode): Promise<Accounts> {
    const accounts = new Accounts(openDatabase(), port, mode);
    await (await getMigrations(accounts.local.options)).runMigrations();
    runSteps(accounts.db);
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
          WHERE role = 'admin' ORDER BY password IS NULL, user.createdAt LIMIT 1`).get()!;
        const { changes } = this.db.prepare('DELETE FROM user WHERE id <> ?').run(id);
        this.db.exec('DELETE FROM session; DELETE FROM link; DELETE FROM token');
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
  getMethods(): { method: SignInMethod; asksUsername: boolean }[] {
    return [{ method: 'local', asksUsername: this.mode === 'accounts' }];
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
    const people = this.listPeople();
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

  async changePassword(userId: string, current: string, password: string, cookieHeader: string | undefined, isSecure: boolean): Promise<SignedIn> {
    return this.exclusive(async () => {
      await this.confirm(userId, current, cookieHeader);
      return this.setPassword(userId, password, await this.hashPassword(password), isSecure);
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

  /** `username` is missing when only a password is asked for. */
  async signIn(username: string | undefined, password: string, cookieHeader: string | undefined, isSecure: boolean): Promise<SignedIn> {
    const name = this.mode === 'password' ? this.listPeople()[0]!.username : username?.toLowerCase();
    if (!name) throw new UserError('The username is missing.');
    // The same words, count and work for a name that nobody has, so that nobody can find out which ones exist
    const session = await this.tries.run(this.toTryKey(name, cookieHeader), LOCAL_TRIES, () => this.exclusive(() => this.startSession(name, password, isSecure)));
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
    const isRight = await this.tries.run(this.toTryKey(username, cookieHeader), LOCAL_TRIES, async () => await this.isPassword(username, password) || null);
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
    const { headers, response } = await (isSecure ? this.secure : this.local).api.signInUsername({ body: { username, password }, returnHeaders: true });
    assert(response, 'The password was just checked');
    const userId = response.user.id;
    this.db.prepare('UPDATE user SET lastSignInAt = ? WHERE id = ?').run(new Date().toISOString(), userId);
    const user = this.db.prepare('SELECT id, name, username, role FROM user WHERE id = ?').get(userId);
    const device = `${randomUUID()}.${userId}`;
    return {
      person: this.toPerson(user as unknown as Person),
      cookies: [
        ...headers.getSetCookie(),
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
    return session ? this.toPerson(session.user as typeof session.user & { username: string }) : null;
  }

  private findLibrary(cookieHeader: string | undefined, isLocal: boolean): Library | undefined {
    const cookies = parseCookies(cookieHeader ?? '');
    if (cookies.has(this.cookies.secure)) return this.secure;
    return isLocal && cookies.has(this.cookies.local) ? this.local : undefined;
  }

  private toPerson({ id, name, username, role }: Omit<Person, 'role'> & { role: string }): Person {
    const known = ROLES.find(known => known === role);
    assert(known, `auth.db has an unknown role: ${role}`);
    return { id, name, username, role: known };
  }

  /** When somebody signs in over another session in the same browser. Tabs that still show the person before then ask again who is signed in. */
  async endSession(cookieHeader: string | undefined, isLocal: boolean): Promise<void> {
    const library = this.findLibrary(cookieHeader, isLocal);
    await library?.api.signOut({ headers: new Headers({ cookie: cookieHeader! }) });
  }

  /** Returns the cookies that delete those of the session. */
  async signOut(cookieHeader: string | undefined, isLocal: boolean): Promise<string[]> {
    const library = this.findLibrary(cookieHeader, isLocal);
    assert(library, 'Only somebody who is signed in gets here');
    return (await library.api.signOut({ headers: new Headers({ cookie: cookieHeader! }), returnHeaders: true })).headers.getSetCookie();
  }

  listPeople(): Account[] {
    const people = this.db.prepare(`SELECT user.id, user.name, username, role, lastSignInAt, password IS NOT NULL AS hasPassword,
      (SELECT MAX(expiresAt) FROM link WHERE link.userId = user.id AND expiresAt > ?) AS linkExpiresAt
      FROM user LEFT JOIN account ON account.userId = user.id ORDER BY user.createdAt`).all(Date.now()) as unknown as (Omit<Account, 'hasPassword' | 'linkExpiresAt'> & { hasPassword: number; linkExpiresAt: number | null })[];
    return people.map(({ hasPassword, linkExpiresAt, ...person }) => ({ ...person, hasPassword: hasPassword === 1, linkExpiresAt: linkExpiresAt === null ? null : new Date(linkExpiresAt).toISOString() }));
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
    return this.exclusive(async () => this.transaction(() => {
      const admin = this.db.prepare("SELECT 1 FROM user WHERE id = ? AND role = 'admin'").get(adminId);
      if (!admin) throw new UserError('Your role does not allow this.', 403);
      const result = change();
      const stays = this.db.prepare("SELECT 1 FROM user JOIN account ON account.userId = user.id WHERE role = 'admin' AND user.method = 'local' AND password IS NOT NULL LIMIT 1").get();
      if (!stays) throw new UserError('One admin with a password must stay.', 409);
      return result;
    }));
  }

  /** Whatever makes an admin, changes one or gets somebody in as one needs the password again. A session alone could be stolen. */
  private async confirmFor(needed: boolean, adminId: string, password: string | undefined, cookieHeader: string | undefined): Promise<void> {
    if (!needed) return;
    if (!password) throw new UserError('Enter your own password for this.', 401);
    await this.confirm(adminId, password, cookieHeader);
  }

  private getPerson(id: string): Identity & { role: Role } {
    const person = this.db.prepare('SELECT name, username, role FROM user WHERE id = ?').get(id);
    if (!person) throw new UserError('This person was removed.', 404);
    return person as unknown as Identity & { role: Role };
  }

  private isAdmin(id: string): boolean {
    return this.getPerson(id).role === 'admin';
  }

  /** Checking a password takes a moment. */
  private checkStillConfirmed(isConfirmed: boolean, id: string): void {
    if (!isConfirmed && this.isAdmin(id)) throw new UserError('This person is an admin now. Try again.', 423);
  }

  async invite(adminId: string, identity: Identity, role: Role, password: string | undefined, cookieHeader: string | undefined): Promise<Identity & { code: string; expiresAt: string }> {
    await this.confirmFor(role === 'admin', adminId, password, cookieHeader);
    return this.changePeople(adminId, () => ({ ...identity, ...this.addLink(this.addPerson(identity, role), INVITATION_MS) }));
  }

  /** For somebody who lost the invitation or forgot the password. */
  async inviteAgain(adminId: string, id: string, password: string | undefined, cookieHeader: string | undefined): Promise<Identity & { code: string; expiresAt: string }> {
    const isConfirmed = this.isAdmin(id);
    await this.confirmFor(isConfirmed, adminId, password, cookieHeader);
    return this.changePeople(adminId, () => {
      this.checkStillConfirmed(isConfirmed, id);
      const { name, username } = this.getPerson(id);
      return { name, username, ...this.addLink(id, INVITATION_MS) };
    });
  }

  async setRole(adminId: string, id: string, role: Role, password: string | undefined, cookieHeader: string | undefined): Promise<Identity> {
    const isConfirmed = role === 'admin' || this.isAdmin(id);
    await this.confirmFor(isConfirmed, adminId, password, cookieHeader);
    return this.changePeople(adminId, () => {
      this.checkStillConfirmed(isConfirmed, id);
      this.db.prepare('UPDATE user SET role = ? WHERE id = ?').run(role, id);
      // A link from before did not need the password, and would now get somebody in as an admin
      if (role === 'admin') this.db.prepare('DELETE FROM link WHERE userId = ?').run(id);
      return this.getPerson(id);
    });
  }

  /** Sessions, tokens and links go with the person. What they decided stays. */
  async remove(adminId: string, id: string, password: string | undefined, cookieHeader: string | undefined): Promise<Identity> {
    const isConfirmed = this.isAdmin(id);
    await this.confirmFor(isConfirmed, adminId, password, cookieHeader);
    return this.changePeople(adminId, () => {
      this.checkStillConfirmed(isConfirmed, id);
      const person = this.getPerson(id);
      this.db.prepare('DELETE FROM user WHERE id = ?').run(id);
      return person;
    });
  }

  /** An admin sees those of everybody. */
  listTokens(person: Person): Token[] {
    return this.db.prepare(`SELECT token.id, token.name, hint, token.createdAt, lastUsedAt, user.name AS owner FROM token JOIN user ON user.id = token.userId
      WHERE user.id = ? OR ? ORDER BY token.createdAt DESC`).all(person.id, Number(hasRole(person, 'admin'))) as unknown as Token[];
  }

  /** The only time that the token itself is known. */
  createToken(person: Person, name: string): { token: string } & Token {
    const token = `swm_${newCode()}`;
    const entry: Token = { id: randomUUID(), name, hint: token.slice(-4), createdAt: new Date().toISOString(), lastUsedAt: null, owner: person.name };
    this.db.prepare('INSERT INTO token (id, hash, hint, userId, name, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entry.id, hashOf(token), entry.hint, person.id, name, entry.createdAt);
    return { token, ...entry };
  }

  /** Returns its name. An admin can revoke those of everybody. */
  deleteToken(person: Person, id: string): string {
    const token = this.db.prepare('DELETE FROM token WHERE id = ? AND (userId = ? OR ?) RETURNING name').get(id, person.id, Number(hasRole(person, 'admin')));
    if (!token) throw new UserError('Token not found', 404);
    return String(token.name);
  }

  /** The person behind the token of an agent, with the role they have now. */
  findTokenOwner(authorization: string | undefined): Person & { token: string } | null {
    const token = /^Bearer (swm_[\w-]+)$/i.exec(authorization ?? '')?.[1];
    const row = token && this.db.prepare(`SELECT token.id AS tokenId, token.name AS token, token.lastUsedAt, user.id, user.name, user.username, user.role
      FROM token JOIN user ON user.id = token.userId WHERE token.hash = ?`).get(hashOf(token));
    if (!row) return null;
    const now = new Date().toISOString();
    // To the minute is enough, and an agent can make many calls
    if (String(row.lastUsedAt).slice(0, 16) !== now.slice(0, 16)) this.db.prepare('UPDATE token SET lastUsedAt = ? WHERE id = ?').run(now, row.tokenId);
    return { ...this.toPerson(row as unknown as Person), token: String(row.token) };
  }
}
