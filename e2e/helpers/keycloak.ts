import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { freePort } from '../../src/__tests__/free-port';

const ADMIN = { username: 'keycloak-admin', password: 'keycloak-admin' };

interface Person {
  username: string;
  name: string;
  email: string;
  groups: string[];
}

/** A real Keycloak, from the folder in KEYCLOAK_HOME. It keeps everything in memory. */
export class Keycloak {
  private log = '';
  private token = { value: '', until: 0 };

  private constructor(private readonly child: ChildProcess, readonly port: number, readonly url: string) {}

  static async start(home: string, url: string): Promise<Keycloak> {
    const port = await freePort();
    const child = spawn(join(home, 'bin', 'kc.sh'), ['start-dev', '--db=dev-mem', `--http-port=${port}`, '--http-host=127.0.0.1', `--hostname=${url}`, '--http-management-scheme=http', `--http-management-port=${await freePort()}`, '--cache=local'], {
      env: { ...process.env, KC_BOOTSTRAP_ADMIN_USERNAME: ADMIN.username, KC_BOOTSTRAP_ADMIN_PASSWORD: ADMIN.password }, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    const keycloak = new Keycloak(child, port, url);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (keycloak.log += chunk));
    for (let attempt = 0; attempt < 600; attempt++) {
      if (child.exitCode !== null) throw new Error(`Keycloak stopped:\n${keycloak.log}`);
      if (await fetch(`http://127.0.0.1:${port}/realms/master`).then((reply) => reply.ok, () => false)) return keycloak;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Keycloak did not start:\n${keycloak.log}`);
  }

  async stop(): Promise<void> {
    const gone = new Promise((resolve) => this.child.once('exit', resolve));
    process.kill(-this.child.pid!); // The script and its Java
    await gone;
  }

  private async call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    if (this.token.until < Date.now()) {
      const reply = await fetch(`http://127.0.0.1:${this.port}/realms/master/protocol/openid-connect/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', ...ADMIN }) });
      this.token = { value: ((await reply.json()) as { access_token: string }).access_token, until: Date.now() + 30_000 };
    }
    const reply = await fetch(`http://127.0.0.1:${this.port}/admin/realms${path}`, { method, headers: { authorization: `Bearer ${this.token.value}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await reply.text();
    if (!reply.ok) throw new Error(`${method} ${path}: ${reply.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** A company with groups, people and one program that signs them in, set up as in docs/LOGIN.md. */
  async addCompany(realm: string, redirectUri: string, groups: string[], people: Person[], password: string): Promise<Company> {
    await this.call('POST', '', { realm, enabled: true, sslRequired: 'none' });
    await this.call('POST', `/${realm}/clients`, {
      clientId: 'spec-workflow', protocol: 'openid-connect', publicClient: false, secret: SECRET, standardFlowEnabled: true, directAccessGrantsEnabled: false, redirectUris: [redirectUri],
      protocolMappers: [{ name: 'groups', protocol: 'openid-connect', protocolMapper: 'oidc-group-membership-mapper', config: { 'claim.name': 'groups', 'full.path': 'false', 'id.token.claim': 'true' } }],
    });
    for (const name of groups) await this.call('POST', `/${realm}/groups`, { name });
    const company = new Company(realm, `${this.url}/realms/${realm}`, (method, path, body) => this.call(method, `/${realm}${path}`, body));
    for (const { username, name, email, groups } of people) {
      const [firstName, lastName] = name.split(' ');
      await this.call('POST', `/${realm}/users`, { username, firstName, lastName, email, emailVerified: true, enabled: true, groups, credentials: [{ type: 'password', value: password, temporary: false }] });
    }
    return company;
  }
}

export const SECRET = 'the-client-secret-of-the-tests';

export class Company {
  constructor(readonly realm: string, readonly issuer: string, private readonly call: <T>(method: string, path: string, body?: unknown) => Promise<T>) {}

  async idOf(username: string): Promise<string> {
    return (await this.call<{ id: string }[]>('GET', `/users?exact=true&username=${username}`))[0]!.id;
  }

  async change(username: string, change: object): Promise<void> {
    const id = await this.idOf(username);
    await this.call('PUT', `/users/${id}`, { ...(await this.call<object>('GET', `/users/${id}`)), ...change });
  }

  /** From now on, this person is in these groups and no others. */
  async setGroups(username: string, names: string[]): Promise<void> {
    const id = await this.idOf(username);
    const all = await this.call<{ id: string; name: string }[]>('GET', '/groups');
    for (const group of all) await this.call(names.includes(group.name) ? 'PUT' : 'DELETE', `/users/${id}/groups/${group.id}`);
  }

  setSecret(secret: string): Promise<void> {
    return this.changeClient({ secret });
  }

  setRedirect(uri: string): Promise<void> {
    return this.changeClient({ redirectUris: [uri] });
  }

  private async changeClient(change: object): Promise<void> {
    const [client] = await this.call<{ id: string }[]>('GET', '/clients?clientId=spec-workflow');
    await this.call('PUT', `/clients/${client!.id}`, { ...client, ...change });
  }

  async remove(): Promise<void> {
    await this.call('DELETE', '');
  }
}
