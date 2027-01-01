import { createHash, randomBytes, X509Certificate } from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { DatabaseSync } from 'node:sqlite';
import { runExclusive } from '../core/atomic-file.js';
import { TooManyTries, UserError } from '../core/errors.js';
import { getAllowedHostsFromEnv } from '../core/request-guard.js';
import { type Connection, type DirectoryGroup, DirectoryError, type DirectoryProblem, DomainController, type LockRule, NOT_COUNTED, readIssuer } from './active-directory.js';
import type { GroupRole } from './group-roles.js';
import type { SignInTries, TryRule } from './sign-in-tries.js';

export type DirectoryRole = GroupRole & DirectoryGroup;

export interface Settings extends Connection {
  /** objectGUID and name of the domain that was tested. */
  domain: { id: string; name: string };
  roles: DirectoryRole[];
  /** When an admin wants fewer than the rule of the domain allows. */
  maxTries?: number;
}

interface Login {
  settings: Settings;
  /** The password of the service account. It leaves this only for a domain controller. */
  secret: string;
}

interface Draft {
  id: string;
  login: Login;
  lock: LockRule;
}

/** People of another domain are other people. */
export const directoryId = ({ domain }: Pick<Settings, 'domain'>) => `ad ${domain.id}`;
const CHECK_MS = 15 * 60 * 1000;
const RETRY_MS = 60 * 1000;
/** Also after a laptop has slept, the next check is not far away. */
const TICK_MS = 10 * 1000;
const MAX_TESTS_PER_MINUTE = 10;
/** One password can be tried on many people. Wrong tries of browsers that nobody of the domain has used count together. */
const STRANGERS = { tries: 30, seconds: 10 * 60 };
const YEARS = 10 * 365 * 24 * 60 * 60;
/**
 * The limits for people come from the domain. For the service account, nobody knows the rule before it has signed in. So its
 * saved password is not sent again after a refusal, until an admin has tested it. In tests, 2 refusals count for all accounts
 * together, because one account has many names.
 */
const SERVICE: TryRule = { free: 1, firstWaitSeconds: YEARS, maxWaitSeconds: YEARS, forgetSeconds: 0 };
const TEST: TryRule = { free: 2, firstWaitSeconds: 31 * 60, maxWaitSeconds: 31 * 60, forgetSeconds: 31 * 60 };
const toServiceKey = ({ account }: Connection, secret: string) => `ad service ${createHash('sha256').update(`${account} ${secret}`).digest('hex')}`;

export const toRule = (tries: number, { quietSeconds }: Pick<LockRule, 'quietSeconds'>): TryRule => ({ free: tries, firstWaitSeconds: quietSeconds, maxWaitSeconds: quietSeconds, forgetSeconds: quietSeconds, countsWithoutAnswer: true });

/** The settings of the login with Active Directory, and every way to a domain controller. accounts.ts decides who gets in. */
export class DirectoryLogins {
  /** What each admin has tested and not saved yet. */
  private readonly drafts = new Map<string, Draft>();
  private tests: number[] = [];
  private strangers: number[] = [];
  private timer?: NodeJS.Timeout;
  private nextCheck = 0;
  /** Why the last check did not work, for the page. */
  problem?: DirectoryProblem;

  constructor(private readonly db: DatabaseSync, private readonly tries: SignInTries) {}

  read(): (Login & { isOn: boolean }) | undefined {
    const row = this.db.prepare("SELECT isOn, settings, secret FROM sign_in_method WHERE method = 'ad'").get();
    return row && { isOn: row.isOn === 1, settings: JSON.parse(String(row.settings)) as Settings, secret: String(row.secret) };
  }

  /** What people can sign in with now. Anybody can open a quick tunnel, and could try Windows passwords there. */
  get current(): Login | undefined {
    const login = this.read();
    return login?.isOn && !this.isOnQuickTunnel ? login : undefined;
  }

  get isOnQuickTunnel(): boolean {
    return getAllowedHostsFromEnv().some(host => `.${host}`.endsWith('.trycloudflare.com'));
  }

  save({ settings, secret }: Login): void {
    this.db.prepare(`INSERT INTO sign_in_method (method, isOn, settings, secret) VALUES ('ad', 1, ?, ?)
      ON CONFLICT (method) DO UPDATE SET isOn = 1, settings = excluded.settings, secret = excluded.secret`).run(JSON.stringify(settings), secret);
  }

  /** They were about the connection from before. */
  forgetTests(): void {
    this.drafts.clear();
  }

  turnOff(): void {
    this.db.exec("UPDATE sign_in_method SET isOn = 0 WHERE method = 'ad'");
  }

  /** Runs `check` now and every 15 minutes. */
  watch(check: () => Promise<void>): void {
    this.timer = setInterval(() => {
      if (!this.current || Date.now() < this.nextCheck) return;
      this.nextCheck = Number.POSITIVE_INFINITY;
      void this.report(check).then(() => { this.nextCheck = Date.now() + CHECK_MS; }, (error: UserError | Error) => {
        this.nextCheck = Date.now() + RETRY_MS;
        if (!(error instanceof UserError) && this.timer) console.error('Active Directory: the check failed.', error);
      });
    }, TICK_MS).unref();
  }

  /** What goes wrong with the servers is for the log, and for the page of the admin. Others learn only that it does not work. */
  async report<T>(task: () => Promise<T>): Promise<T> {
    try {
      const result = await task();
      if (this.problem) console.error('Active Directory: it works again');
      this.problem = undefined;
      return result;
    } catch (error) {
      if (!(error instanceof DirectoryError)) throw error;
      // One line is enough, also when many people try
      if (error.problem !== this.problem) console.error(`Active Directory: ${error.message}`);
      this.problem = error.problem;
      throw new UserError('Active Directory does not answer. Try again later.', 503);
    }
  }

  /** Soon after a change, so that nobody waits for it. */
  checkSoon(): void {
    this.nextCheck = Math.min(this.nextCheck, 0);
  }

  close(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Asks the first server that answers. A password of a person goes to this one and to no other. */
  async use<T>({ settings, secret }: Login, task: (controller: DomainController) => Promise<T>): Promise<T> {
    let problem: unknown;
    for (const server of settings.servers) {
      let controller: DomainController;
      try {
        controller = await this.open(server, settings, secret, toServiceKey(settings, secret), SERVICE);
        if (controller.domain.id !== settings.domain.id) {
          await controller.close();
          throw new DirectoryError('other-domain', server);
        }
      } catch (error) {
        problem = error instanceof TooManyTries ? new DirectoryError('account', server, 'refused before') : error;
        if (!(problem instanceof DirectoryError)) throw error;
        // The others would count the same wrong password again
        if (problem.problem === 'account') break;
        continue;
      }
      try {
        return await task(controller);
      } finally {
        await controller.close();
      }
    }
    throw problem;
  }

  /** One after another, or many people who sign in at once would send a wrong password many times. Only a clear refusal counts. */
  private open(server: string, connection: Connection, secret: string, key: string, rule: TryRule): Promise<DomainController> {
    return DomainController.open(server, connection, secret, send => runExclusive(`ad service ${server}`, async () => {
      const isRight = await this.tries.run({ [key]: rule }, async () => {
        const refusal = await send();
        if (refusal && NOT_COUNTED.includes(refusal)) throw new DirectoryError('account', server, refusal);
        return refusal ? null : true;
      }, () => 'undo');
      if (!isRight) throw new DirectoryError('account', server, 'wrong password');
    }));
  }

  /** Goes through everything that has to work, and says what does not. Remembers the connection for the next steps when all does. */
  async test(adminId: string, given: Connection & { secret?: string }): Promise<{ problem: DirectoryProblem; server: string; issuer?: string } | { tested: string; domain: string; lock: LockRule }> {
    const now = Date.now();
    this.tests = this.tests.filter(at => at > now - 60_000);
    if (this.tests.length >= MAX_TESTS_PER_MINUTE) throw new TooManyTries(Math.ceil((this.tests[0]! + 60_000 - now) / 1000));
    this.tests.push(now);
    const { secret: typed, ...connection } = given;
    const saved = this.read();
    const secret = typed ?? (saved && isSameConnection(saved.settings, connection) ? saved.secret : undefined);
    if (!secret) throw new UserError('Enter the password of the service account.');
    let first: DomainController['domain'] | undefined;
    try {
      for (const server of connection.servers) {
        const controller = await this.open(server, connection, secret, 'ad test', TEST);
        try {
          first ??= controller.domain;
          if (controller.domain.id !== first.id) throw new DirectoryError('other-domain', server);
          await controller.checkReading();
        } finally {
          await controller.close();
        }
      }
    } catch (error) {
      if (!(error instanceof DirectoryError)) throw error;
      console.error(`Active Directory: ${error.message}`);
      const { problem, server } = error;
      return { problem, server, ...(problem === 'untrusted' && { issuer: await readIssuer(server) }) };
    }
    this.tries.forget(toServiceKey(connection, secret));
    const id = randomBytes(16).toString('base64url');
    const { name, lock } = first!;
    this.drafts.set(adminId, { id, lock, login: { settings: { ...connection, domain: { id: first!.id, name }, roles: [] }, secret } });
    return { tested: id, domain: name, lock };
  }

  /** Whether it is the connection that is on, with the saved password. */
  isCurrent({ secret, ...connection }: Connection & { secret?: string }): boolean {
    const { current } = this;
    return current !== undefined && secret === undefined && isSameConnection(current.settings, connection);
  }

  /** The connection that was tested, or the one that is on. */
  choose(adminId: string, tested: string | undefined): Login {
    const draft = this.drafts.get(adminId);
    const login = tested === undefined ? this.current : draft?.id === tested ? draft.login : undefined;
    if (!login) throw new UserError('Test the connection again.', 409);
    return login;
  }

  /** Strangers cannot try one password on everybody. People on a browser that they have used before go on. */
  async limitStrangers<T>(isStranger: boolean, task: () => Promise<T>): Promise<T> {
    if (!isStranger) return task();
    const now = Date.now();
    this.strangers = this.strangers.filter(at => at > now - STRANGERS.seconds * 1000);
    if (this.strangers.length >= STRANGERS.tries) throw new TooManyTries(Math.ceil((this.strangers[0]! - now) / 1000) + STRANGERS.seconds);
    this.strangers.push(now);
    try {
      const result = await task();
      this.forgive(now);
      return result;
    } catch (error) {
      if (!(error instanceof UserError && error.statusCode === 401)) this.forgive(now);
      throw error;
    }
  }

  private forgive(at: number): void {
    const index = this.strangers.indexOf(at);
    if (index >= 0) this.strangers.splice(index, 1);
  }
}

function isSameConnection({ servers, account, ca }: Connection, other: Connection): boolean {
  return isDeepStrictEqual([servers, account, ca], [other.servers, other.account, other.ca]);
}

/** Reads a file with a certificate, in either format that Windows writes. */
export function readCertificate(file: string): string {
  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(Buffer.from(file, 'base64'));
  } catch {
    throw new UserError('This file is not a certificate.', 422);
  }
  // With the certificate of something in between, Node.js trusts nothing
  if (!certificate.checkIssued(certificate)) throw new UserError('This is not a root certificate.', 422);
  return certificate.toString();
}

export function describeCertificate(pem: string): { name: string; until: string } {
  const { subject, validToDate } = new X509Certificate(pem);
  return { name: /^CN=(.+)$/m.exec(subject)?.[1] ?? subject.replaceAll('\n', ', '), until: validToDate.toISOString() };
}
