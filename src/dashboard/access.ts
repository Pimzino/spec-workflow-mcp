import assert from 'assert';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type AuthMode, hasLogin, hasRole, type Person, type Role } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
import { isLocalHost } from '../core/request-guard.js';
import type { Accounts } from './accounts.js';
import { type AuthChoice, hasAccounts, saveMode } from './auth-choice.js';
import { checkFolder } from './auth-folder.js';
import type { ReviewHistory } from './review-history.js';

/** Who may use a route. "token" is for agents, and tokens open nothing else, so an agent can never approve. */
type Access = 'public' | 'token' | Role;

/** Every route of the dashboard. It does not start with one that is not here. */
export const ROUTES: Record<Access, string[]> = {
  public: ['OPTIONS *', 'POST /register', 'GET /*', 'GET /favicon.ico', 'GET /api/test', 'GET /api/auth/sso', 'GET /api/auth/callback/sso', 'POST /api/auth/sign-in', 'POST /api/auth/link', 'POST /api/auth/link/person'],
  token: ['GET /mcp', 'POST /mcp', 'DELETE /mcp'],
  viewer: [
    'GET /ws',
    'GET /api/auth/session',
    'POST /api/auth/sign-out',
    'POST /api/auth/password',
    'GET /api/start-at-login',
    'GET /api/changelog/:version',
    'GET /api/jobs',
    'GET /api/jobs/:jobId',
    'GET /api/jobs/:jobId/history',
    'GET /api/jobs/:jobId/stats',
    'GET /api/projects/list',
    'GET /api/projects/summary',
    ...[
      'activity',
      'approvals',
      'approvals/:id/content',
      'approvals/:id/diff',
      'approvals/:id/snapshots',
      'approvals/:id/snapshots/:version',
      'changelog/:version',
      'info',
      'specs',
      'specs/:name',
      'specs/:name/all',
      'specs/:name/all/archived',
      'specs/:name/assets/*',
      'specs/:name/implementation-log',
      'specs/:name/implementation-log/task/:taskId/stats',
      'specs/:name/tasks/progress',
      'specs/archived',
      'steering/:name',
      'tasks'
    ].map(path => `GET /api/projects/:projectId/${path}`)
  ],
  reviewer: [
    'GET /api/auth/sso/confirm',
    'GET /api/auth/tokens',
    'POST /api/auth/tokens',
    'DELETE /api/auth/tokens/:id',
    'POST /api/projects/:projectId/approvals/:id/:action',
    'POST /api/projects/:projectId/approvals/:id/snapshot',
    'POST /api/projects/:projectId/approvals/batch/:action',
    'POST /api/projects/:projectId/approvals/batch/undo',
    'POST /api/projects/:projectId/specs/:name/archive',
    'POST /api/projects/:projectId/specs/:name/implementation-log',
    'POST /api/projects/:projectId/specs/:name/unarchive',
    'PUT /api/projects/:projectId/specs/:name/:document',
    'PUT /api/projects/:projectId/specs/:name/implementation-log/:logId/discoveries/:id',
    'PUT /api/projects/:projectId/specs/:name/tasks/:taskId/status',
    'PUT /api/projects/:projectId/steering/:name'
  ],
  admin: [
    'POST /api/auth/mode',
    'GET /api/auth/sso/test',
    'GET /api/auth/sso/settings',
    'PUT /api/auth/sso/settings',
    'DELETE /api/auth/sso/settings',
    'POST /api/auth/sso/settings/test',
    'POST /api/auth/sso/settings/tried',
    'GET /api/auth/ad/settings',
    'PUT /api/auth/ad/settings',
    'DELETE /api/auth/ad/settings',
    'POST /api/auth/ad/settings/test',
    'POST /api/auth/ad/settings/groups',
    'POST /api/auth/ad/settings/person',
    'GET /api/auth/people',
    'POST /api/auth/people',
    'PUT /api/auth/people/:id',
    'DELETE /api/auth/people/:id',
    'POST /api/auth/people/:id/link',
    'POST /api/auth/people/:id/allow',
    'POST /api/jobs',
    'PUT /api/jobs/:jobId',
    'DELETE /api/jobs/:jobId',
    'POST /api/jobs/:jobId/run',
    'POST /api/projects/add',
    'DELETE /api/projects/:projectId'
  ]
};

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
  }
}

/** Agents show it to the person who has to add the token. */
export const TOKEN_NEEDED = 'This dashboard has a login, so an agent needs a token. Create one in the dashboard under Settings > Access tokens, and add it as the header "Authorization: Bearer <token>".';

const TOKEN_PAUSED = 'This token is paused. Its owner has no access any more, or nobody can tell: the last sign-in with the company login was 7 days ago, or Active Directory has not answered for 24 hours. It works again after the next sign-in of its owner, or when Active Directory answers.';

/** Without a login, everybody who gets through is the owner of this computer. */
const OWNER: Person = { id: '', name: '', username: '', role: 'admin' };

/** Whether the dashboard has a login, and who can sign in. Only the command line can turn a login off. */
export class Auth {
  private constructor(public mode: AuthMode, readonly fixed: boolean, private readonly port: number, public accounts?: Accounts) {}

  static async open({ mode, fixed }: Omit<AuthChoice, 'saved'>, port: number): Promise<Auth> {
    return new Auth(mode, fixed, port, hasLogin(mode) ? await openAccounts(port, mode) : undefined);
  }

  /** Who decided. Only with accounts, because otherwise everybody is the same person. */
  get history(): ReviewHistory | undefined {
    return this.mode === 'accounts' ? this.accounts!.history : undefined;
  }

  async turnOn(mode: AuthMode): Promise<Accounts> {
    assert(hasLogin(mode));
    if (this.fixed) throw new UserError('The login was chosen with --auth or SPEC_WORKFLOW_AUTH, so it cannot be changed here.', 409);
    if (this.mode !== 'off') throw new UserError('The login is already on.', 409);
    if (mode === 'password' && hasAccounts()) {
      throw new UserError('This dashboard has accounts for several people. Choose Accounts, or start it with --auth password to remove all but one.', 409);
    }
    await checkFolder().catch((error: Error) => { throw new UserError(error.message, 409); });
    await saveMode(mode);
    this.accounts = await openAccounts(this.port, mode);
    this.mode = mode;
    return this.accounts;
  }

  findPerson(request: FastifyRequest): Promise<Person | null> {
    return this.accounts ? this.accounts.findPerson(request.headers.cookie, isLocalHost(request.headers.host)) : Promise.resolve(OWNER);
  }
}

/** Loaded here, because most people have no login and the library is large. */
async function openAccounts(port: number, mode: AuthMode): Promise<Accounts> {
  const { Accounts } = await import('./accounts.js');
  const accounts = await Accounts.open(port, mode);
  accounts.arrangePeople();
  accounts.watchDirectory();
  return accounts;
}

/** Gives every route its role. Call it before the first route. */
export function requireRoles(app: FastifyInstance): void {
  const roles = new Map(Object.entries(ROUTES).flatMap(([access, routes]) => routes.map(route => [route, access as Access] as const)));
  app.addHook('onRoute', route => {
    for (const method of [route.method].flat()) {
      const name = `${method === 'HEAD' ? 'GET' : method} ${route.url === '/' ? route.url : route.url.replace(/\/$/, '')}`;
      const access = roles.get(name);
      assert(access, `${name} needs a role in access.ts`);
      route.config = { ...route.config, access };
    }
  });
}

/** Finds out who asks. It does not refuse anybody yet, so that the log and the rate limit see every request. */
export function identify(auth: Auth) {
  return async (request: FastifyRequest): Promise<void> => {
    const isAgent = request.routeOptions.config.access === 'token';
    request.person = isAgent && auth.accounts ? auth.accounts.findTokenOwner(request.headers.authorization) : await auth.findPerson(request);
  };
}

/** Somebody can be removed while the rest of a slow request is still on its way, so changes are checked again when all of it is here. */
export function checkAgain(auth: Auth) {
  const [find, check] = [identify(auth), authorize(auth)];
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
    const { access } = request.routeOptions.config;
    if (access === undefined || access === 'public' || ['GET', 'HEAD'].includes(request.method)) return;
    await find(request);
    return check(request, reply);
  };
}

/** Refuses everybody who does not have the role of the route. */
export function authorize(auth: Auth) {
  return async ({ routeOptions: { config: { access } }, person }: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
    // An address that is not a route has no role, and gets a 404
    if (access === undefined || access === 'public') return;
    if (!person) {
      if (access === 'token') {
        return reply.code(401).header('WWW-Authenticate', 'Bearer').send({ error: TOKEN_NEEDED });
      }
      return reply.code(401).send({ error: 'Sign in first.', setup: auth.accounts!.needsSetup(), methods: auth.accounts!.getMethods() });
    }
    if (!hasRole(person, access === 'token' ? 'reviewer' : access)) {
      return reply.code(403).send({ error: person.isPaused ? TOKEN_PAUSED : access === 'token' ? 'The person who made this token is a viewer now, and viewers cannot use agents here.' : 'Your role does not allow this.' });
    }
  };
}
