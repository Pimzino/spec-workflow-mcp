import assert from 'assert';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AUTH_MODES, hasLogin, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type Person, type Role, USERNAME } from '../../core/auth-mode.js';
import { UserError } from '../../core/errors.js';
import { isLocalHost } from '../../core/request-guard.js';
import type { Auth } from '../access.js';
import type { Accounts, Identity, Proof, SignInMethod } from '../accounts.js';
import type { WebSocketHub } from '../websocket-hub.js';
import { describeLink } from '../utils.js';
import { companyRoutes } from './company-login.js';
import { directoryRoutes } from './directory-login.js';
import { body, password, proof, role, text } from './schemas.js';

const newPassword = text(MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH);
const identity = { name: { ...text(100), pattern: '\\S' }, username: { type: 'string', pattern: USERNAME.source } };

/** Signing in and out, links that set a password, and the tokens of agents. The roles are in access.ts. */
export async function authRoutes(app: FastifyInstance, { auth, hub, url, allowedHosts }: { auth: Auth; hub: WebSocketHub; url: string; allowedHosts: readonly string[] }) {
  /** The accounts, for routes that only make sense with a login. */
  const accounts = (): Accounts => {
    if (!auth.accounts) throw new UserError('This dashboard has no login.', 409);
    return auth.accounts;
  };
  const team = (): Accounts => {
    if (auth.mode !== 'accounts') throw new UserError('This dashboard has no accounts.', 409);
    return accounts();
  };
  /** A password must not cross a network in clear text. */
  const isSecure = ({ headers: { origin } }: FastifyRequest): boolean => {
    assert(origin, 'The request guard requires it');
    const { protocol, host } = new URL(origin);
    if (protocol !== 'https:' && !isLocalHost(host)) throw new UserError('This connection is not encrypted. Open the dashboard with https:// to sign in.', 426);
    return protocol === 'https:';
  };
  /** Where the person who gets a link can open it. Somebody at this computer may see it on localhost, but others cannot. */
  const toUrl = (origin: string, code: string): string => {
    const publicName = isLocalHost(new URL(origin).host) && allowedHosts.find(host => !host.startsWith('.'));
    return `${publicName ? `https://${publicName}` : origin}/setup#${code}`;
  };
  const sendCookies = (reply: FastifyReply, cookies: string[]) => {
    void hub.checkAccess();
    return reply.header('set-cookie', cookies).send({ success: true });
  };
  const welcome = async (request: FastifyRequest, reply: FastifyReply, { person, cookies }: { person: Person; cookies: string[] }) => {
    request.person = person; // For the log
    await accounts().endSession(request.headers.cookie, isLocalHost(request.headers.host));
    return sendCookies(reply, cookies);
  };

  app.get('/session', async ({ person }) => ({
    mode: auth.mode, fixed: auth.fixed, ...person!, method: auth.accounts?.getPerson(person!.id).method, company: auth.accounts?.company.current?.settings.name, directory: auth.accounts?.directory.current !== undefined
  }));

  app.post<{ Body: { method: SignInMethod; username?: string; password: string } }>('/sign-in', {
    schema: body({ method: { enum: ['local', 'ad'] satisfies SignInMethod[] }, password }, { username: text(100) })
  }, async (request, reply) => {
    const { method, username = '', password } = request.body;
    // Only a name that exists, because people type passwords into the wrong field
    const known = method === 'ad' ? `ad:${username.toLowerCase()}` : username.toLowerCase();
    request.about = accounts().listPeople().find(person => person.username === known)?.username;
    // A password goes only to the way that the person chose
    const signIn = method === 'ad' ? team().signInWithDirectory : accounts().signIn;
    return welcome(request, reply, await signIn.call(accounts(), username, password, request.headers.cookie, isSecure(request)));
  });

  app.post<{ Body: { code: string } }>('/link/person', { schema: body({ code: text(100) }) }, async ({ body: { code } }) => accounts().describeLink(code));

  app.post<{ Body: { code: string; password: string } & Partial<Identity> }>('/link', { schema: body({ code: text(100), password: newPassword }, identity) }, async (request, reply) => {
    const { code, password, name, username } = request.body;
    return welcome(request, reply, await accounts().useLink(code, password, isSecure(request), name && username ? { name: name.trim(), username } : undefined));
  });

  app.post<{ Body: { current: string; password: string } }>('/password', { schema: body({ current: password, password: newPassword }) }, async (request, reply) => {
    const { body: { current, password }, headers, person } = request;
    return sendCookies(reply, (await accounts().changePassword(person!.id, current, password, headers.cookie, isLocalHost(headers.host), isSecure(request))).cookies);
  });

  app.post('/sign-out', async ({ headers }, reply) => sendCookies(reply, await accounts().endSession(headers.cookie, isLocalHost(headers.host))));

  app.post<{ Body: { mode: string } }>('/mode', { schema: body({ mode: { enum: AUTH_MODES.filter(hasLogin) } }) }, async ({ body: { mode } }) => {
    const turnedOn = await auth.turnOn(AUTH_MODES.find(known => known === mode)!);
    void hub.checkAccess();
    if (turnedOn.needsSetup()) console.error(`Login: ${mode}. Nobody can sign in yet.\n${describeLink(turnedOn.createLink(), url, allowedHosts)}`);
    return { success: true };
  });

  app.get('/people', async () => team().listPeople());

  app.post<{ Body: Identity & { role: Role } & Proof }>('/people', { schema: body({ ...identity, role }, proof) }, async request => {
    const { body: { name, username, role, ...proof }, headers, person } = request;
    request.about = `${username}: ${role}`;
    const { code, ...invited } = await team().invite(person!.id, { name: name.trim(), username }, role, proof, headers.cookie);
    return { ...invited, url: toUrl(headers.origin!, code) };
  });

  app.post<{ Params: { id: string }; Body: Proof }>('/people/:id/link', { schema: body({}, proof) }, async request => {
    const { params, body: proof, headers, person } = request;
    const { code, ...invited } = await team().inviteAgain(person!.id, params.id, proof, headers.cookie);
    request.about = invited.username;
    return { ...invited, url: toUrl(headers.origin!, code) };
  });

  app.put<{ Params: { id: string }; Body: { role: Role } & Proof }>('/people/:id', { schema: body({ role }, proof) }, async request => {
    const { params, body: { role, ...proof }, headers, person } = request;
    const { username } = await team().setRole(person!.id, params.id, role, proof, headers.cookie);
    request.about = `${username}: ${role}`;
    void hub.checkAccess();
    return { success: true };
  });

  app.delete<{ Params: { id: string }; Body: Proof }>('/people/:id', { schema: body({}, proof) }, async request => {
    const { params, body: proof, headers, person } = request;
    request.about = (await team().remove(person!.id, params.id, proof, headers.cookie)).username;
    void hub.checkAccess();
    return { success: true };
  });

  app.post<{ Params: { id: string }; Body: Proof }>('/people/:id/allow', { schema: body({}, proof) }, async request => {
    const { params, body: proof, headers, person } = request;
    request.about = (await team().allowAgain(person!.id, params.id, proof, headers.cookie)).username;
    return { success: true };
  });

  app.get('/tokens', async ({ person }) => accounts().listTokens(person!));

  app.post<{ Body: { name: string } & Proof }>('/tokens', { schema: body({ name: text(100) }, proof) }, async request => {
    const { body: { name, ...proof }, headers, person } = request;
    request.about = name;
    return accounts().createToken(person!, name, proof, headers.cookie);
  });

  app.delete<{ Params: { id: string } }>('/tokens/:id', async request => {
    request.about = accounts().deleteToken(request.person!, request.params.id);
    return { success: true };
  });

  await app.register(directoryRoutes, { prefix: '/ad', team, hub });
  await app.register(companyRoutes, { prefix: '/sso', team, hub, allowedHosts });
  app.get<{ Querystring: Record<'state' | 'code' | 'iss' | 'error', string | undefined> }>('/callback/sso', {
    schema: { querystring: { type: 'object', properties: { state: text(200), code: text(8000), iss: text(1000), error: text(200) } } }
  }, async (request, reply) => {
    const { to, cookies, person, about } = await team().finishCompanyLogin(request.query, request.headers.cookie);
    if (person) request.person = person; // For the log
    request.about = about;
    void hub.checkAccess();
    return reply.header('set-cookie', cookies).redirect(to, 303);
  });
}
