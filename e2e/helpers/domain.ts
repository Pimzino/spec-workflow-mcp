import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, connect, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createTlsServer, type TlsOptions } from 'node:tls';
import { Attribute, Change, Client, escapeFilter } from 'ldapts';
import tls from 'node:tls';

/** A domain controller for tests only. e2e/helpers/domain-controller.sh makes it, with these names and this password. */
export const [DC1, DC2] = ['dc1.corp.example', 'dc2.corp.example'];
export const SERVICE = { account: 'svc-specs@corp.example', password: 'Svc-Passw0rd-1' };
const ADMIN = { account: 'Administrator@corp.example', password: 'Adm1n-Test-Passw0rd' };
const BASE = 'DC=corp,DC=example';
const TESTS = `OU=Spec Workflow tests,${BASE}`;
const BINARY = ['objectGUID', 'objectSid'];
const toPassword = (password: string) => Buffer.from(`"${password}"`, 'utf16le');
/** 100 nanoseconds since 1601. */
const toWindowsTime = (date: Date) => String((BigInt(date.getTime()) + 11_644_473_600_000n) * 10_000n);

/** Changes people and groups in a real domain, as an administrator does. Everything is below one folder, which each test starts empty. */
export class Domain {
  private constructor(private readonly client: Client, readonly caFile: string) {}

  static get port(): number {
    return Number(process.env.AD_TEST_PORT);
  }

  static async open(): Promise<Domain> {
    const caFile = process.env.AD_TEST_CA!;
    const ca = readFileSync(caFile);
    const client = new Client({ url: `ldaps://${DC1}`, timeout: 20_000, createSecureConnection: () => tls.connect({ host: '127.0.0.1', port: Domain.port, servername: DC1, ca }) });
    await client.bind(ADMIN.account, ADMIN.password);
    const domain = new Domain(client, caFile);
    await domain.add(TESTS, 'organizationalUnit', {}).catch(() => undefined); // Left over from a test that was stopped
    await domain.empty('');
    await domain.add(`CN=svc-specs,${TESTS}`, 'user', { sAMAccountName: 'svc-specs', userPrincipalName: SERVICE.account, unicodePwd: toPassword(SERVICE.password), userAccountControl: '66048' });
    return domain;
  }

  async close(): Promise<void> {
    await this.empty('');
    await this.client.del(TESTS);
    await this.client.unbind();
  }

  /** Everything except the service account. People first, because nobody can delete a group that is the primary one of somebody. */
  async empty(except = 'svc-specs'): Promise<void> {
    for (const kind of ['user', 'group']) {
      const { searchEntries } = await this.client.search(TESTS, { scope: 'sub', filter: escapeFilter`(&(objectClass=${kind})(!(sAMAccountName=${except})))`, attributes: ['cn'] });
      for (const { dn } of searchEntries) await this.client.del(dn);
    }
  }

  private async add(dn: string, objectClass: string, attributes: Record<string, string | Buffer>): Promise<void> {
    await this.client.add(dn, Object.entries({ objectClass, ...attributes }).map(([type, value]) => new Attribute({ type, values: [value] as string[] | Buffer[] })));
  }

  private async find(name: string) {
    const { searchEntries } = await this.client.search(BASE, { scope: 'sub', filter: escapeFilter`(sAMAccountName=${name})`, attributes: ['sAMAccountName', 'objectSid', 'lockoutTime', 'badPwdCount'], explicitBufferAttributes: BINARY });
    if (searchEntries.length !== 1) throw new Error(`${searchEntries.length} entries are called ${name}`);
    return searchEntries[0]!;
  }

  /** `place` is the name in the tree, where more signs are allowed than in a username. */
  async addPerson(login: string, name: string, password: string, groups: string[] = [], place = login): Promise<void> {
    await this.add(`CN=${place.replace(/[,=+<>#;"\\]/g, '\\$&')},${TESTS}`, 'user', { sAMAccountName: login, displayName: name, unicodePwd: toPassword(password), userAccountControl: '512' });
    for (const group of groups) await this.join(group, login);
  }

  /** A group for the whole domain, or only for one part of it. */
  async addGroup(name: string, members: string[] = [], kind: 'global' | 'local' | 'mail' = 'global'): Promise<void> {
    await this.add(`CN=${name},${TESTS}`, 'group', { sAMAccountName: name, groupType: { global: '-2147483646', local: '-2147483644', mail: '2' }[kind] });
    for (const member of members) await this.join(name, member);
  }

  async join(group: string, member: string): Promise<void> {
    await this.change((await this.find(group)).dn, 'add', { member: (await this.find(member)).dn });
  }

  async leave(group: string, member: string): Promise<void> {
    await this.change((await this.find(group)).dn, 'delete', { member: (await this.find(member)).dn });
  }

  async isIn(group: string, member: string): Promise<boolean> {
    const { searchEntries } = await this.client.search((await this.find(group)).dn, { scope: 'base', filter: escapeFilter`(member=${(await this.find(member)).dn})`, attributes: ['cn'] });
    return searchEntries.length > 0;
  }

  private async change(dn: string, operation: 'add' | 'delete' | 'replace', attributes: Record<string, string | Buffer>): Promise<void> {
    await this.client.modify(dn, Object.entries(attributes).map(([type, value]) => new Change({ operation, modification: new Attribute({ type, values: [value] as string[] | Buffer[] }) })));
  }

  async set(login: string, attributes: Record<string, string | Buffer>): Promise<void> {
    await this.change((await this.find(login)).dn, 'replace', attributes);
  }

  setPassword(login: string, password: string): Promise<void> {
    return this.set(login, { unicodePwd: toPassword(password) });
  }

  expire(login: string, at: Date): Promise<void> {
    return this.set(login, { accountExpires: toWindowsTime(at) });
  }

  /** Makes a group the primary one. AD keeps that apart from all other groups. */
  async setPrimaryGroup(login: string, group: string): Promise<void> {
    await this.set(login, { primaryGroupID: String(((await this.find(group)).objectSid as Buffer).readUInt32LE(24)) });
  }

  /** Another name, username and place, as after a marriage. */
  async rename(login: string, next: { login: string; name: string }): Promise<void> {
    const { dn } = await this.find(login);
    await this.change(dn, 'replace', { sAMAccountName: next.login, displayName: next.name });
    await this.client.modifyDN(dn, `CN=${next.login}`);
  }

  async renameGroup(name: string, next: string): Promise<void> {
    const { dn } = await this.find(name);
    await this.client.modifyDN(dn, `CN=${next}`);
  }

  async remove(login: string): Promise<void> {
    await this.client.del((await this.find(login)).dn);
  }

  /** What Windows itself counts. */
  async wrongPasswords(login: string): Promise<{ count: number; isLocked: boolean }> {
    const { badPwdCount, lockoutTime } = await this.find(login);
    return { count: Number(badPwdCount), isLocked: Number(lockoutTime) > 0 };
  }

  /** From now on, `reader` may not read whether the account is disabled or expired. */
  async hide(login: string, reader: string): Promise<void> {
    const { dn } = await this.find(login);
    const { searchEntries: [entry] } = await this.client.search(dn, { scope: 'base', attributes: ['nTSecurityDescriptor'], explicitBufferAttributes: ['nTSecurityDescriptor'] });
    const before = entry!.nTSecurityDescriptor as Buffer;
    const sid = (await this.find(reader)).objectSid as Buffer;
    // An entry that denies (6) reading (0x10) one set of properties, "account restrictions"
    const denied = Buffer.concat([Buffer.from([6, 0, 0, 0, 0x10, 0, 0, 0, 1, 0, 0, 0]), Buffer.from('0042164cc020d011a76800aa006e0529', 'hex'), sid]);
    denied.writeUInt16LE(denied.length, 2);
    const list = before.readUInt32LE(16);
    const after = Buffer.concat([before.subarray(0, list + 8), denied, before.subarray(list + 8)]);
    after.writeUInt16LE(before.readUInt16LE(list + 2) + denied.length, list + 2);
    after.writeUInt16LE(before.readUInt16LE(list + 4) + 1, list + 4);
    for (const at of [4, 8, 12]) if (before.readUInt32LE(at) > list) after.writeUInt32LE(before.readUInt32LE(at) + denied.length, at);
    await this.set(login, { nTSecurityDescriptor: after });
  }

  /** As somebody who sits at a Windows computer. */
  async typeWrongPassword(login: string, times: number): Promise<void> {
    const { dn } = await this.find(login);
    for (let i = 0; i < times; i++) {
      const client = new Client({ url: `ldaps://${DC1}`, createSecureConnection: () => tls.connect({ host: '127.0.0.1', port: Domain.port, servername: DC1, ca: readFileSync(this.caFile) }) });
      await client.bind(dn, `wrong ${i}`).catch(() => undefined);
      await client.unbind();
    }
  }

  /** When the domain locks an account. */
  setLockRule(threshold: number): Promise<void> {
    return this.change(BASE, 'replace', { lockoutThreshold: String(threshold) });
  }

  /** A rule for one person, which only domain admins can read. Nothing takes it away again. */
  async addOwnRule(login: string, threshold: number): Promise<void> {
    const dn = `CN=${login},CN=Password Settings Container,CN=System,${BASE}`;
    await this.client.del(dn).catch(() => undefined);
    await this.add(dn, 'msDS-PasswordSettings', {
      'msDS-PasswordSettingsPrecedence': '1', 'msDS-PasswordReversibleEncryptionEnabled': 'FALSE', 'msDS-PasswordHistoryLength': '0', 'msDS-PasswordComplexityEnabled': 'FALSE', 'msDS-MinimumPasswordLength': '1',
      'msDS-MinimumPasswordAge': '0', 'msDS-MaximumPasswordAge': '-36288000000000', 'msDS-LockoutThreshold': String(threshold), 'msDS-LockoutObservationWindow': '-18000000000', 'msDS-LockoutDuration': '-18000000000', 'msDS-PSOAppliesTo': (await this.find(login)).dn,
    });
  }
}

/** Where the names of the domain controllers lead, and servers that are not what they should be. */
export class Routes {
  private readonly servers: Server[] = [];
  private readonly sockets = new Set<Socket>();
  private readonly routes: Record<string, number> = {};
  /** How many connections the next ones may open before the line is cut. */
  cutAfter = Number.POSITIVE_INFINITY;
  connections = 0;
  /** When the dashboard has sent something for this many times, the line to this server is cut, or no answer comes back. */
  cutAt?: { name: string; message: number; isSilent?: true };
  /** What a server received that is no domain controller. */
  received = '';

  private constructor(private readonly folder: string) {}

  static async create(): Promise<Routes> {
    const routes = new Routes(await realpath(await mkdtemp(join(tmpdir(), 'specwf-ad-'))));
    await routes.toDomain(DC1);
    return routes;
  }

  get env(): Record<string, string> {
    const load = ['route-ldaps.mjs', 'skip-time.mjs'].map((file) => `--import=${new URL(file, import.meta.url).href}`);
    return { LDAPS_ROUTES: join(this.folder, 'routes.json'), NODE_OPTIONS: load.join(' ') };
  }

  private async listen(server: Server): Promise<number> {
    this.servers.push(server);
    server.on('connection', (socket: Socket) => {
      this.sockets.add(socket);
      socket.on('error', () => socket.destroy()).on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as { port: number }).port;
  }

  private set(name: string, port?: number): Promise<void> {
    if (port === undefined) delete this.routes[name];
    else this.routes[name] = port;
    return writeFile(join(this.folder, 'routes.json'), JSON.stringify(this.routes));
  }

  /** The real one, over a line that can be cut. */
  async toDomain(name: string): Promise<void> {
    await this.set(name, await this.listen(createServer((socket) => {
      if (++this.connections > this.cutAfter) return socket.destroy();
      const other = connect(Domain.port, '127.0.0.1');
      this.sockets.add(other);
      other.on('error', () => socket.destroy()).on('close', () => socket.destroy());
      socket.on('close', () => other.destroy());
      socket.pipe(other).pipe(socket);
      const { cutAt } = this;
      let sent = 0;
      if (cutAt?.name === name) socket.on('data', () => ++sent === cutAt.message && (cutAt.isSilent ? other.unpipe(socket) : socket.destroy()));
    })));
  }

  async toNowhere(name: string): Promise<void> {
    await this.set(name);
    for (const socket of this.sockets) socket.destroy();
  }

  /** Something that hangs up when it is asked for an encrypted connection, as Windows does without a certificate. */
  async toNoCertificate(name: string): Promise<void> {
    await this.set(name, await this.listen(createServer((socket) => socket.once('data', () => socket.resetAndDestroy()))));
  }

  /** A server with a certificate for `subject`, from another company. Returns the file of that company's root certificate. */
  async toOther(name: string, subject = name, days = 2): Promise<string> {
    const file = (kind: string) => join(this.folder, `${kind}-${this.servers.length}.pem`);
    const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' });
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=Other Root CA', '-keyout', file('ca-key'), '-out', file('ca'), '-addext', 'basicConstraints=critical,CA:TRUE');
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${subject}`, '-keyout', file('key'), '-out', file('request'));
    await writeFile(file('names'), `subjectAltName=DNS:${subject}`);
    openssl('x509', '-req', '-in', file('request'), '-CA', file('ca'), '-CAkey', file('ca-key'), '-CAcreateserial', '-days', String(days), '-extfile', file('names'), '-out', file('cert'));
    const ca = file('ca');
    const options: TlsOptions = { key: readFileSync(file('key')), cert: readFileSync(file('cert')) };
    // Answers every question like a directory that is not Active Directory: here is the entry, and nothing in it
    await this.set(name, await this.listen(createTlsServer(options, (socket) => socket.on('error', () => undefined).on('data', (data: Buffer) => {
      this.received += data.toString('latin1');
      const id = data.subarray(data.indexOf(2, 1), data.indexOf(2, 1) + 2 + data[data.indexOf(2, 1) + 1]!);
      const answer = (operation: number[]) => Buffer.concat([Buffer.from([0x30, id.length + operation.length]), id, Buffer.from(operation)]);
      socket.write(Buffer.concat([answer([0x64, 4, 4, 0, 0x30, 0]), answer([0x65, 7, 0x0a, 1, 0, 4, 0, 4, 0])]));
    })).on('tlsClientError', () => undefined)));
    return ca;
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await Promise.all(this.servers.map((server) => new Promise((resolve) => server.close(resolve))));
    await rm(this.folder, { recursive: true });
  }
}
