import assert from 'assert';
import { createSecureContext, getCACertificates, connect as connectTls, type SecureContext } from 'tls';
import { BusyError, Client, type Entry, escapeFilter, InvalidCredentialsError, NoSuchObjectError, ResultCodeError, UnavailableError } from 'ldapts';
import { hasCode } from '../core/errors.js';

/** Where the domain controllers of a company are, and the account that may look people up there. */
export interface Connection {
  /** Full names, as in the certificates. */
  servers: string[];
  /** Such as svc-specs@corp.example. */
  account: string;
  /** The root certificate of the company. Without it, this computer decides which certificates it trusts. */
  ca?: string;
}

/** How many wrong passwords of one person may reach the domain, and after how long without one it has forgotten them. */
export interface LockRule {
  /** When Windows locks an account. 0 means never. */
  threshold: number;
  tries: number;
  quietSeconds: number;
}

export interface Domain {
  /** objectGUID of the domain. It never changes. */
  id: string;
  name: string;
  lock: LockRule;
}

export interface DirectoryGroup {
  /** The SID, which stays when a group gets another name. */
  group: string;
  name: string;
  /** Where it is, such as "corp.example / Groups". */
  path: string;
}

export interface DirectoryPerson {
  /** objectGUID. It never changes and is never used again, unlike names. */
  id: string;
  dn: string;
  login: string;
  name: string;
  /** SIDs, also of groups in groups and of the primary group. */
  groups: string[];
  standing: 'ok' | 'disabled' | 'expired';
  isLocked: boolean;
  /** pwdLastSet. Another value means another password. */
  passwordSetAt: string;
  /** The password rule that counts for this person alone, if there is one. */
  ownRule?: string;
}

/** The page has a text for each. Anything more goes to the log of the server. */
export type DirectoryProblem = 'down' | 'no-certificate' | 'untrusted' | 'expired' | 'wrong-name' | 'not-ad' | 'account' | 'unreadable' | 'other-domain' | 'locks-at-once';

export class DirectoryError extends Error {
  constructor(readonly problem: DirectoryProblem, readonly server: string, detail = '') {
    super(`${server}: ${problem}${detail && ` (${detail})`}`);
  }
}

const CONNECT_MS = 5_000;
const ANSWER_MS = 8_000;
/** Only Active Directory says this about itself. Others lack what matching and groups need. */
const ACTIVE_DIRECTORY = '1.2.840.113556.1.4.800';
/** People with the right password get these: it has expired, or has to be changed first. */
const MUST_CHANGE = ['532', '773'];
const [NORMAL_ACCOUNT, DISABLED, LOCKED] = [0x200, 0x2, 0x10];
const MIN_QUIET_SECONDS = 30 * 60;
const BINARY = ['objectGUID', 'objectSid', 'tokenGroups'];
const GROUP = ['objectSid', 'cn'];

/** What this computer trusts. Reading it takes a moment. */
let systemTrust: SecureContext | undefined;
const toContext = (ca: string | undefined): SecureContext => ca
  ? createSecureContext({ ca, minVersion: 'TLSv1.2' })
  : systemTrust ??= createSecureContext({ ca: [...new Set([...getCACertificates('default'), ...getCACertificates('system')])], minVersion: 'TLSv1.2' });

/** Half of what locks the account, and 4 at most. If that is 0, nothing may be sent. */
function toLockRule(threshold: number, windowSeconds: number): LockRule {
  return { threshold, tries: threshold === 0 ? 4 : Math.min(4, Math.floor(threshold / 2)), quietSeconds: Math.max(MIN_QUIET_SECONDS, windowSeconds) + 60 };
}

const toSid = (sid: Buffer): string => `S-${sid[0]}-${sid.readUIntBE(2, 6)}-${Array.from({ length: sid[1]! }, (_, i) => sid.readUInt32LE(8 + 4 * i)).join('-')}`;
const fromSid = (sid: string): string => {
  const [revision, authority, ...parts] = sid.split('-').slice(1).map(Number);
  const bytes = Buffer.alloc(8 + 4 * parts.length);
  bytes.writeUInt8(revision!, 0);
  bytes.writeUInt8(parts.length, 1);
  bytes.writeUIntBE(authority!, 2, 6);
  parts.forEach((part, i) => bytes.writeUInt32LE(part, 8 + 4 * i));
  return bytes.toString('hex').replace(/../g, '\\$&');
};
/** "CN=Team,OU=Groups,DC=corp,DC=example" is in "corp.example / Groups". */
function toPath(dn: string, domain: string): string {
  const parts = (dn.match(/(?:\\.|[^\\,])+/g) ?? []).slice(1).filter(part => !/^DC=/i.test(part));
  return [domain, ...parts.reverse().map(part => part.replace(/^[^=]+=/, '').replace(/\\(.)/g, '$1'))].join(' / ');
}
const toDomainName = (base: string) => base.split(',').map(part => part.replace(/^DC=/i, '')).join('.').toLowerCase();

const all = (value: Entry[string] | undefined): (string | Buffer)[] => [value ?? []].flat();

/** One domain controller, over a connection that is encrypted and checked. The service account reads, and nothing is ever written. */
export class DomainController {
  domain!: Domain;
  private base!: string;
  private readonly client: Client;

  private constructor(readonly server: string, private readonly connection: Connection) {
    this.client = this.createClient();
  }

  /** `signIn` runs the only step that sends the password of the service account. It gets false when the domain refuses it. */
  static async open(server: string, connection: Connection, password: string, signIn: (send: () => Promise<boolean>) => Promise<unknown>): Promise<DomainController> {
    const controller = new DomainController(server, connection);
    try {
      await controller.ask(async client => {
        // Before any password, and everybody may ask for it
        const root = await controller.readOne('', ['defaultNamingContext', 'supportedCapabilities']);
        if (!all(root?.supportedCapabilities).includes(ACTIVE_DIRECTORY)) throw new DirectoryError('not-ad', server);
        controller.base = controller.text(root!, 'defaultNamingContext');
        await signIn(async () => {
          const refusal = await controller.bind(client, connection.account, password);
          if (refusal) console.error(`Active Directory: ${server} refused the service account (${refusal})`);
          return !refusal;
        });
        controller.domain = await controller.readDomain();
        // One wrong password is too many, so nobody may send any
        if (controller.domain.lock.tries === 0) throw new DirectoryError('locks-at-once', server);
      });
      return controller;
    } catch (error) {
      await controller.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.client.unbind();
  }

  private createClient(): Client {
    // rejectUnauthorized, so that not even NODE_TLS_REJECT_UNAUTHORIZED turns the check off
    return new Client({
      url: `ldaps://${this.server}:636`, connectTimeout: CONNECT_MS, timeout: ANSWER_MS,
      tlsOptions: { servername: this.server, rejectUnauthorized: true, secureContext: toContext(this.connection.ca) }
    });
  }

  /** Turns everything that goes wrong on the way into a problem with a text. */
  private async ask<T>(task: (client: Client) => Promise<T>): Promise<T> {
    try {
      return await task(this.client);
    } catch (error) {
      assert(error instanceof Error);
      // A UserError is about the one who asks, such as too many tries
      if (error instanceof DirectoryError || 'statusCode' in error) throw error;
      throw new DirectoryError(toProblem(error), this.server, 'code' in error ? String(error.code) : error.message);
    }
  }

  /** What the domain says against it, or nothing. Every other error is no answer. */
  private async bind(client: Client, name: string, password: string): Promise<string | undefined> {
    // A server takes an empty password for somebody without a name and says yes. What comes after a zero byte, it may not read.
    assert(password && !password.includes('\0'), 'The password was checked before');
    try {
      await client.bind(name, password);
      return undefined;
    } catch (error) {
      if (error instanceof InvalidCredentialsError) return /data ([0-9a-f]+)/i.exec(error.message)?.[1]?.toLowerCase() ?? 'refused';
      throw error;
    }
  }

  private async readOne(base: string, attributes: string[]): Promise<Entry | undefined> {
    const { searchEntries } = await this.client.search(base, { scope: 'base', attributes, explicitBufferAttributes: BINARY }).catch(error => {
      if (error instanceof NoSuchObjectError) return { searchEntries: [] };
      throw error;
    });
    return searchEntries[0];
  }

  private async search(filter: string, attributes: string[], sizeLimit: number): Promise<Entry[]> {
    return (await this.client.search(this.base, { scope: 'sub', filter, attributes, sizeLimit, explicitBufferAttributes: BINARY })).searchEntries;
  }

  /** A value that the service account may not read must never count as "enabled" or "no groups". */
  private text(entry: Entry, name: string): string {
    const [value] = all(entry[name]);
    if (typeof value !== 'string' || !value) throw new DirectoryError('unreadable', this.server, name);
    return value;
  }

  private bytes(entry: Entry, name: string): Buffer[] {
    const values = all(entry[name]).filter(value => Buffer.isBuffer(value));
    if (values.length === 0) throw new DirectoryError('unreadable', this.server, name);
    return values;
  }

  private async readDomain(): Promise<Domain> {
    const entry = await this.readOne(this.base, ['objectGUID', 'lockoutThreshold', 'lockOutObservationWindow']);
    if (!entry) throw new DirectoryError('unreadable', this.server, this.base);
    return {
      id: this.toId(entry), name: toDomainName(this.base),
      lock: toLockRule(Number(this.text(entry, 'lockoutThreshold')), toSeconds(this.text(entry, 'lockOutObservationWindow')))
    };
  }

  /** If it can read one person, it can read the others. Not itself or an admin, whom other rights protect. */
  async checkReading(): Promise<void> {
    const [someone] = await this.ask(() => this.search(escapeFilter`(&(objectCategory=person)(objectClass=user)(!(adminCount=1))(!(sAMAccountName=${this.connection.account.split('@')[0]!})))`, ['objectGUID'], 1));
    if (!someone) throw new DirectoryError('unreadable', this.server, 'people');
    await this.readPerson(this.toId(someone));
  }

  private toId(entry: Entry): string {
    return this.bytes(entry, 'objectGUID')[0]!.toString('hex');
  }

  /** The ID of the one person with this name. */
  findPerson(login: string): Promise<string | undefined> {
    return this.ask(async () => {
      const found = await this.search(escapeFilter`(&(objectCategory=person)(objectClass=user)(sAMAccountName=${login}))`, ['objectGUID'], 2);
      return found.length === 1 ? this.toId(found[0]!) : undefined;
    });
  }

  /** Nothing for somebody who was deleted. */
  readPerson(id: string): Promise<DirectoryPerson | undefined> {
    assert(/^[0-9a-f]{32}$/.test(id));
    return this.ask(async () => {
      const entry = await this.readOne(`<GUID=${id}>`, ['objectGUID', 'sAMAccountName', 'displayName', 'userAccountControl', 'msDS-User-Account-Control-Computed', 'accountExpires', 'pwdLastSet', 'tokenGroups', 'msDS-ResultantPSO']);
      if (!entry) return undefined;
      assert.equal(this.toId(entry), id);
      const login = this.text(entry, 'sAMAccountName');
      const flags = Number(this.text(entry, 'userAccountControl'));
      const expires = BigInt(this.text(entry, 'accountExpires'));
      return {
        id, dn: entry.dn, login,
        name: String(all(entry.displayName)[0] ?? login),
        // Everybody has a primary group, so no groups at all means that the account may not read them
        groups: this.bytes(entry, 'tokenGroups').map(toSid),
        standing: (flags & (NORMAL_ACCOUNT | DISABLED)) !== NORMAL_ACCOUNT ? 'disabled' : expires > 0n && toMs(expires) <= Date.now() ? 'expired' : 'ok',
        isLocked: (Number(this.text(entry, 'msDS-User-Account-Control-Computed')) & LOCKED) !== 0,
        passwordSetAt: this.text(entry, 'pwdLastSet'),
        ownRule: all(entry['msDS-ResultantPSO']).map(String)[0]
      };
    });
  }

  /** Some people have a rule of their own, which often only domain admins may read. They get one try then. */
  readLockRule({ ownRule }: DirectoryPerson): Promise<LockRule> {
    return this.ask(async () => {
      if (!ownRule) return this.domain.lock;
      const entry = await this.readOne(ownRule, ['msDS-LockoutThreshold', 'msDS-LockoutObservationWindow']);
      const [threshold, window] = [all(entry?.['msDS-LockoutThreshold'])[0], all(entry?.['msDS-LockoutObservationWindow'])[0]];
      if (!threshold || !window) return { ...this.domain.lock, tries: 1 };
      return toLockRule(Number(threshold), toSeconds(String(window)));
    });
  }

  /** On a connection of its own, which never belongs to anybody else. No other server gets this password. */
  async checkPassword({ dn }: DirectoryPerson, password: string): Promise<'right' | 'must-change' | 'wrong'> {
    const client = this.createClient();
    try {
      const refusal = await this.ask(() => this.bind(client, dn, password));
      return refusal === undefined ? 'right' : MUST_CHANGE.includes(refusal) ? 'must-change' : 'wrong';
    } finally {
      await client.unbind();
    }
  }

  /** Only security groups, because the others give nobody any rights. */
  findGroups(text: string): Promise<DirectoryGroup[]> {
    return this.ask(async () => (await this.search(escapeFilter`(&(objectCategory=group)(groupType:1.2.840.113556.1.4.803:=2147483648)(|(cn=${text}*)(sAMAccountName=${text}*)))`, GROUP, 20)).map(entry => this.toGroup(entry)));
  }

  /** What these groups are called now. Those that were deleted are missing. */
  readGroups(groups: string[]): Promise<DirectoryGroup[]> {
    return this.ask(async () => (await this.search(`(|${groups.map(group => `(objectSid=${fromSid(group)})`).join('')})`, GROUP, groups.length)).map(entry => this.toGroup(entry)));
  }

  private toGroup(entry: Entry): DirectoryGroup {
    return { group: toSid(this.bytes(entry, 'objectSid')[0]!), name: this.text(entry, 'cn'), path: toPath(entry.dn, this.domain.name) };
  }
}

/** Windows counts in steps of 100 nanoseconds, since 1601. Lengths are below zero. */
const toMs = (time: bigint) => Number(time / 10_000n) - 11_644_473_600_000;
const toSeconds = (length: string) => Number(-BigInt(length) / 10_000_000n);

function toProblem(error: Error): DirectoryProblem {
  if (hasCode(error, 'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID')) return 'expired';
  if (hasCode(error, 'ERR_TLS_CERT_ALTNAME_INVALID')) return 'wrong-name';
  // It answers, and refuses the question
  if (error instanceof ResultCodeError) return error instanceof BusyError || error instanceof UnavailableError ? 'down' : 'unreadable';
  // Windows opens the port without a certificate too, and hangs up
  if (hasCode(error, 'ECONNRESET')) return 'no-certificate';
  // OpenSSL has many words for a certificate that it does not trust
  if (/CERT|SIGNED|ISSUER|SIGNATURE|CA_MD|EE_KEY|CA_KEY|INVALID_CA|PURPOSE/.test((error as NodeJS.ErrnoException).code ?? '')) return 'untrusted';
  return 'down';
}

/** Who issued the certificate, for the page. Nothing is sent over this connection, so it does not matter that nobody checks it. */
export function readIssuer(server: string): Promise<string | undefined> {
  return new Promise(resolve => {
    const socket = connectTls({ host: server, port: 636, servername: server, rejectUnauthorized: false, timeout: CONNECT_MS });
    const finish = (issuer?: string) => {
      socket.destroy();
      resolve(issuer?.slice(0, 200));
    };
    socket.once('secureConnect', () => {
      const { issuer } = socket.getPeerCertificate();
      finish([issuer.CN ?? issuer.O].flat()[0]);
    });
    socket.once('timeout', () => finish());
    socket.on('error', () => finish());
  });
}
