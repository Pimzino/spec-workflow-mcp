import assert from 'assert';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AUTH_MODES, hasLogin, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type Person } from '../../core/auth-mode.js';
import { UserError } from '../../core/errors.js';
import { isLocalHost } from '../../core/request-guard.js';
import type { Auth } from '../access.js';
import type { Accounts, SignInMethod } from '../accounts.js';
import type { WebSocketHub } from '../websocket-hub.js';
import { describeLink } from '../utils.js';

const text = (maxLength: number, minLength = 1) => ({ type: 'string', minLength, maxLength });
const body = (properties: Record<string, object>) => ({ body: { type: 'object', required: Object.keys(properties), properties } });

/** Signing in and out, links that set a password, and the tokens of agents. The roles are in access.ts. */
export async function authRoutes(app: FastifyInstance, { auth, hub, url, allowedHosts }: { auth: Auth; hub: WebSocketHub; url: string; allowedHosts: readonly string[] }) {
  /** The accounts, for routes that only make sense with a login. */
  const accounts = (): Accounts => {
    if (!auth.accounts) throw new UserError('This dashboard has no login.', 409);
    return auth.accounts;
  };
  /** A password must not cross a network in clear text. */
  const isSecure = ({ headers: { origin } }: FastifyRequest): boolean => {
    assert(origin, 'The request guard requires it');
    const { protocol, host } = new URL(origin);
    if (protocol !== 'https:' && !isLocalHost(host)) throw new UserError('This connection is not encrypted. Open the dashboard with https:// to sign in.', 426);
    return protocol === 'https:';
  };
  const welcome = (request: FastifyRequest, reply: FastifyReply, { person, cookies }: { person: Person; cookies: string[] }) => {
    request.person = person; // For the log
    void hub.checkAccess();
    return reply.header('set-cookie', cookies).send({ success: true });
  };

  app.get('/session', async ({ person }) => ({ mode: auth.mode, fixed: auth.fixed, name: person!.name, role: person!.role }));

  app.post<{ Body: { method: SignInMethod; password: string } }>('/sign-in', { schema: body({ method: { enum: ['local'] satisfies SignInMethod[] }, password: text(MAX_PASSWORD_LENGTH) }) }, async (request, reply) => {
    const { password } = request.body;
    return welcome(request, reply, await accounts().signIn(password, request.headers.cookie, isSecure(request)));
  });

  app.post<{ Body: { code: string; password: string } }>('/link', { schema: body({ code: text(100), password: text(MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH) }) }, async (request, reply) => {
    const { code, password } = request.body;
    return welcome(request, reply, await accounts().useLink(code, password, isSecure(request)));
  });

  app.post('/sign-out', async ({ headers }, reply) => {
    const cookies = await accounts().signOut(headers.cookie, isLocalHost(headers.host));
    void hub.checkAccess();
    return reply.header('set-cookie', cookies).send({ success: true });
  });

  app.post<{ Body: { mode: string } }>('/mode', { schema: body({ mode: { enum: AUTH_MODES.filter(hasLogin) } }) }, async ({ body: { mode } }) => {
    const turnedOn = await auth.turnOn(AUTH_MODES.find(known => known === mode)!);
    void hub.checkAccess();
    if (turnedOn.needsSetup()) console.error(`Login: ${mode}. Nobody can sign in yet.\n${describeLink(turnedOn.createLink(), url, allowedHosts)}`);
    return { success: true };
  });

  app.get('/tokens', async ({ person }) => accounts().listTokens(person!.id));

  app.post<{ Body: { name: string } }>('/tokens', { schema: body({ name: text(100) }) }, async ({ body: { name }, person }) => accounts().createToken(person!.id, name));

  app.delete<{ Params: { id: string } }>('/tokens/:id', async ({ params, person }) => {
    accounts().deleteToken(person!.id, params.id);
    return { success: true };
  });
}
