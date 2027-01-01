import assert from 'assert';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import { parseCookies } from 'better-auth/cookies';
import { UserError } from '../core/errors.js';
import { getAllowedHostsFromEnv } from '../core/request-guard.js';
import { findRole, type GroupRole } from './group-roles.js';
import { checkKeys, CLOCK_SECONDS, discover, identify, type Identity, toSignIn } from './oidc.js';
import { CALLBACK_PATH, type Connection, ENTRA_HOSTS, type Problem, PROVIDERS, type Purpose, rolesByHand, SignInProblem } from './providers.js';

export interface Settings extends Connection {
  /** The public address of the dashboard. The provider sends people back there and nowhere else. */
  address: string;
  roles: GroupRole[];
}

export interface CompanyLogin {
  isOn: boolean;
  settings: Settings;
  secret: string;
}

/** Travels in a signed cookie, so that an answer counts only in the browser that asked. */
interface Flow {
  purpose: Purpose;
  state: string;
  startedAt: number;
  /** A changed provider does not finish what another one began. */
  connection: string;
  /** Where to go afterwards. */
  to: string;
  /** Who was signed in, and the session that a new one replaces. */
  userId?: string;
  session?: string;
}

type Login = Omit<CompanyLogin, 'isOn'>;

/** An admin who signs in to see whether it works, and what came back. */
interface Try {
  login: Login;
  result?: { identity?: Identity; knowsTime?: boolean; problem?: Problem };
}

export interface Returned {
  flow: Flow;
  login: Login;
  identity: Identity;
}

export interface Start {
  purpose: Purpose;
  /** The page to go to after the sign-in. */
  to?: string;
  /** What to try, if it is not saved yet. */
  tested?: string;
}

const FLOW_SECONDS = 10 * 60;
const CONFIRMATION_MS = 5 * 60 * 1000;
/** Each asks the provider once. Strangers could otherwise use up what the provider allows this dashboard. */
const MAX_RETURNS_PER_MINUTE = 100;

const hashOf = (text: string) => createHash('sha256').update(text).digest('base64url');
/** Two with the same one are the same provider for everybody who signs in. At Google, every company has the same address. */
export const providerId = ({ issuer, domain }: Connection) => ['sso', issuer, ...(domain ? [domain] : [])].join(' ');
const identifyConnection = ({ kind, issuer, clientId, address }: Settings) => hashOf(JSON.stringify([kind, issuer, clientId, address]));

/** The settings of the company login, and everything on the way to the provider and back. accounts.ts decides who gets in. */
export class CompanyLogins {
  /** What each admin has tested and not saved yet. The page names it, so that one that was given up never gets saved. */
  private readonly drafts = new Map<string, { id: string; login: Login }>();
  private readonly tries = new Map<string, Try>();
  /** So that nobody can use an answer twice. By the time when it is too old anyway. */
  private readonly used = new Map<string, number>();
  private cleaned = 0;
  private returns = { since: 0, count: 0 };
  private readonly confirmations = new Map<string, { userId: string; until: number }>();

  /** `sign` ends everything on its way when the mode of the login changes. */
  constructor(private readonly db: DatabaseSync, private readonly sign: (text: string) => string, private readonly cookie: string) {}

  /** The secret leaves this only for the provider itself. */
  read(): CompanyLogin | undefined {
    const row = this.db.prepare("SELECT isOn, settings, secret FROM sign_in_method WHERE method = 'sso'").get();
    return row && { isOn: row.isOn === 1, settings: JSON.parse(String(row.settings)) as Settings, secret: String(row.secret) };
  }

  /** What people can sign in with now. */
  get current(): CompanyLogin | undefined {
    const login = this.read();
    return login?.isOn ? login : undefined;
  }

  save({ settings, secret }: Login): void {
    this.db.prepare(`INSERT INTO sign_in_method (method, isOn, settings, secret) VALUES ('sso', 1, ?, ?)
      ON CONFLICT (method) DO UPDATE SET isOn = 1, settings = excluded.settings, secret = excluded.secret`).run(JSON.stringify(settings), secret);
    this.forgetTests();
  }

  /** They were about the login from before. */
  private forgetTests(): void {
    this.drafts.clear();
    this.tries.clear();
  }

  /** Whether the provider sends people back to this dashboard. Its public name can have changed since the set-up. */
  hasMoved({ address }: Settings): boolean {
    return !getAllowedHostsFromEnv().includes(new URL(address).hostname);
  }

  turnOff(): void {
    this.db.exec("UPDATE sign_in_method SET isOn = 0 WHERE method = 'sso'");
    this.forgetTests();
  }

  /** Asks the provider about itself. Says what is wrong, and remembers the settings for the next steps when nothing is. */
  async test(adminId: string, connection: Connection, newSecret: string | undefined, address: string): Promise<{ problem: Problem } | { tested: string }> {
    const saved = this.read();
    // Otherwise a stolen session could send the secret to an address of its own
    const isSame = saved?.settings.issuer === connection.issuer;
    const secret = newSecret ?? (isSame && saved.settings.clientId === connection.clientId ? saved.secret : undefined);
    if (!secret) throw new UserError('Enter the client secret.');
    try {
      const found = await discover(connection.issuer, true);
      // Everybody who has signed in would have another ID then
      const isOtherKind = saved?.settings.issuer === found.issuer && PROVIDERS[saved.settings.kind].subject !== PROVIDERS[connection.kind].subject;
      const isEntra = ENTRA_HOSTS.includes(new URL(found.issuer).hostname);
      if (isEntra && connection.kind !== 'entra' || isOtherKind && this.db.prepare('SELECT 1 FROM account WHERE providerId = ?').get(providerId(saved.settings))) throw new UserError('This address belongs to another kind of provider.', 409);
      await checkKeys(found);
      const id = randomBytes(16).toString('base64url');
      this.drafts.set(adminId, { id, login: { settings: { ...connection, issuer: found.issuer, address, roles: [] }, secret } });
      return { tested: id };
    } catch (error) {
      return { problem: this.explain(error) };
    }
  }

  /** The connection that was tested, or the one that is on. */
  choose(adminId: string, tested: string | undefined): Login {
    const draft = this.drafts.get(adminId);
    const login = tested === undefined ? this.current : draft?.id === tested ? draft.login : undefined;
    if (!login) throw new UserError('Test the connection again.', 409);
    return login;
  }

  /** What came back when this admin signed in to try it, and which role that gives. */
  describeTry(adminId: string, roles: GroupRole[]) {
    const { login, result } = this.tries.get(adminId) ?? {};
    if (!login || !result) throw new UserError('Nobody has tried it yet.', 404);
    const { identity, knowsTime, problem } = result;
    return { problem, knowsTime, name: identity?.name, groups: identity?.groups, byHand: rolesByHand(login.settings), match: identity && findRole(roles, identity.groups) };
  }

  /** Nobody can make or read these without the secret of the login. */
  private toSecrets(state: string, { address }: Settings) {
    return { state, nonce: this.sign(`nonce ${state}`), verifier: this.sign(`verifier ${state}`), redirectUri: `${address}${CALLBACK_PATH}` };
  }

  private toCookie(value: string, seconds: number): string {
    // Lax, because people come back from another site
    return `${this.cookie}=${value}; Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  }

  get endCookie(): string {
    return this.toCookie('', 0);
  }

  /** Where the browser goes next, and the cookie that it needs when it comes back. */
  async start({ purpose, to = '/', tested }: Start, person?: { userId: string; session: string }): Promise<{ url: string; cookie: string }> {
    const login = purpose === 'test' ? this.choose(person!.userId, tested) : this.current;
    if (!login) throw new UserError('The company login is off.', 409);
    const { settings } = login;
    if (this.hasMoved(settings)) throw new SignInProblem('moved');
    if (purpose === 'test') this.tries.set(person!.userId, { login });
    const state = randomBytes(32).toString('base64url');
    const flow: Flow = { purpose, state, startedAt: Date.now(), connection: identifyConnection(settings), to, ...person };
    const url = await toSignIn(settings, this.toSecrets(state, settings), purpose !== 'sign-in');
    const text = Buffer.from(JSON.stringify(flow)).toString('base64url');
    return { url, cookie: this.toCookie(`${text}.${this.sign(`flow ${text}`)}`, FLOW_SECONDS) };
  }

  /** What this browser has begun. Nothing if the answer is not for it, comes too late or a second time. */
  readFlow(cookieHeader: string | undefined, state: string | undefined): Flow | undefined {
    const [text = '', signature = ''] = parseCookies(cookieHeader ?? '').get(this.cookie)?.split('.') ?? [];
    const [given, expected] = [Buffer.from(signature), Buffer.from(this.sign(`flow ${text}`))];
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
    const flow = JSON.parse(Buffer.from(text, 'base64url').toString()) as Flow;
    const until = flow.startedAt + FLOW_SECONDS * 1000;
    if (flow.state !== state || until < Date.now() || this.used.has(flow.state)) return undefined;
    if (Date.now() - this.cleaned > 60_000) {
      this.cleaned = Date.now();
      for (const [state, end] of this.used) if (end < this.cleaned) this.used.delete(state);
    }
    this.used.set(flow.state, until);
    return flow;
  }

  /** Who came back. */
  async finish(flow: Flow, { code, iss, error }: { code?: string; iss?: string; error?: string }): Promise<Returned> {
    // Whoever is signed in does not have to wait because of strangers
    if (!flow.session) this.countReturn();
    const login = flow.purpose === 'test' ? this.tries.get(flow.userId!)?.login : this.current;
    if (!login || identifyConnection(login.settings) !== flow.connection) throw new SignInProblem('expired', 'The company login was changed in the meantime');
    if (!code) throw new SignInProblem(error === 'access_denied' ? 'cancelled' : 'failed', `The provider sent no code: ${/^[\w.-]{1,60}$/.exec(error ?? '')?.[0]}`);
    const identity = await identify(login.settings, login.secret, { code, iss }, this.toSecrets(flow.state, login.settings));
    return { flow, login, identity };
  }

  private countReturn(): void {
    const now = Date.now();
    if (now - this.returns.since > 60_000) this.returns = { since: now, count: 0 };
    this.returns.count++;
    // One line is enough for the log
    if (this.returns.count > MAX_RETURNS_PER_MINUTE) throw new SignInProblem('down', this.returns.count === MAX_RETURNS_PER_MINUTE + 1 ? `More than ${MAX_RETURNS_PER_MINUTE} sign-ins in a minute, so the others have to wait` : undefined);
  }

  /** Some providers ignore that they should ask again, or do not say when they last did. */
  isFresh({ startedAt }: Flow, { signedInAt }: Identity): boolean {
    return signedInAt !== undefined && signedInAt >= startedAt / 1000 - CLOCK_SECONDS && signedInAt <= Date.now() / 1000 + CLOCK_SECONDS;
  }

  recordTry({ userId }: Flow, result: Try['result']): void {
    const begun = this.tries.get(userId!);
    if (begun) begun.result = result;
  }

  /** The page that asked gets this code and sends it with the change. It works once, so a stolen session alone is not enough. */
  confirm(userId: string): string {
    for (const [hash, { until }] of this.confirmations) if (until < Date.now()) this.confirmations.delete(hash);
    const code = randomBytes(32).toString('base64url');
    this.confirmations.set(hashOf(code), { userId, until: Date.now() + CONFIRMATION_MS });
    return code;
  }

  useConfirmation(userId: string, code: string | undefined): void {
    const hash = hashOf(code ?? '');
    const confirmation = this.confirmations.get(hash);
    if (confirmation?.userId === userId) this.confirmations.delete(hash);
    if (confirmation?.userId !== userId || confirmation.until < Date.now()) throw new UserError('Confirm with your company login that it is you.', 401);
  }

  /** The problem for the page. What exactly went wrong is for the log of the server. */
  explain(error: unknown): Problem {
    assert(error instanceof Error);
    if (!(error instanceof SignInProblem)) throw error;
    if (error.message !== error.problem) console.error(`Company login: ${error.message}`);
    return error.problem;
  }
}

/** A name that no local account can have, because of the colon. The ID at the end is there when two people have the same. */
export const toUsername = (login: string, id?: string): string => `sso:${login.toLowerCase()}${id ? `#${id.slice(0, 8)}` : ''}`;

/** With a company login, tokens stop when their owner has not been here for a while, because nobody tells us who has left. */
const TOKEN_DAYS = 7;

export const isPaused = ({ providerId: of, role, lastSignInAt }: Record<string, unknown>, login: CompanyLogin | undefined): boolean =>
  !login || of !== providerId(login.settings) || role === 'none' || role === 'blocked' || !(Date.parse(String(lastSignInAt)) >= Date.now() - TOKEN_DAYS * 24 * 60 * 60 * 1000);
