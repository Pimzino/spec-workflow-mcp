import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Accounts, Proof } from '../accounts.js';
import type { GroupRole } from '../group-roles.js';
import { CALLBACK_PATH, type Connection, PROVIDERS, type Purpose, rolesByHand, SignInProblem } from '../providers.js';
import { UserError } from '../../core/errors.js';
import type { WebSocketHub } from '../websocket-hub.js';
import { body, proof, role, text } from './schemas.js';

const groupRoles = { type: 'array', maxItems: 100, items: { type: 'object', required: ['group', 'role'], additionalProperties: false, properties: { group: { ...text(300), pattern: '\\S' }, role } } };

/** Signing in at the company, and its settings. The roles are in access.ts. */
export async function companyRoutes(app: FastifyInstance, { team, hub, allowedHosts }: { team: () => Accounts; hub: WebSocketHub; allowedHosts: readonly string[] }) {
  /** The provider knows one fixed address. A quick tunnel has a new one each time, and its names belong to everybody. */
  const findAddress = (origin?: string): string | undefined => {
    const names = allowedHosts.filter(host => !host.startsWith('.'));
    const here = origin?.startsWith('https://') ? new URL(origin) : undefined;
    return here && names.includes(here.hostname) ? here.origin : names[0] && `https://${names[0]}`;
  };
  const go = (purpose: Purpose) => async ({ query: { to, tested }, headers }: FastifyRequest<{ Querystring: { to?: string; tested?: string } }>, reply: FastifyReply) => {
    // Only a page of this dashboard, whatever was asked for
    const { pathname, search } = new URL(to ?? '/', 'https://dashboard.invalid');
    try {
      const { url, cookie } = await team().startCompanyLogin({ purpose, to: pathname.replace(/^\/+/, '/') + search, tested }, headers.cookie);
      return reply.header('set-cookie', cookie).redirect(url, 303);
    } catch (error) {
      if (!(error instanceof SignInProblem)) throw error;
      const problem = team().company.explain(error);
      return reply.redirect(purpose === 'sign-in' ? `/sign-in#${problem}` : `/signed-in#problem=${problem}`, 303);
    }
  };
  app.get('/', { schema: { querystring: { type: 'object', properties: { to: { ...text(2000), pattern: '^/(?![/\\\\\\s])' } } } } }, go('sign-in'));
  app.get('/confirm', go('confirm'));
  app.get('/test', { schema: { querystring: { type: 'object', properties: { tested: text(100) } } } }, go('test'));

  app.get<{ Querystring: { at?: string } }>('/settings', { schema: { querystring: { type: 'object', properties: { at: text(300) } } } }, async ({ query }) => {
    const login = team().company.read();
    const saved = login?.isOn ? login.settings.address : undefined;
    // With several names, the provider knows the one from the set-up
    const address = saved && allowedHosts.includes(new URL(saved).hostname) ? saved : findAddress(query.at);
    // Without the secret, which nobody can read here
    return { redirectUri: address && address + CALLBACK_PATH, movedFrom: saved === address ? undefined : saved, isOn: login?.isOn ?? false, settings: login?.settings, people: team().countCompanyPeople() };
  });

  app.post<{ Body: Connection & { secret?: string } & Proof }>('/settings/test', {
    schema: body({ kind: { enum: Object.keys(PROVIDERS) }, issuer: text(500), clientId: text(300), name: { ...text(60), pattern: '\\S' } }, { secret: text(1000), claim: text(200), domain: text(253), ...proof })
  }, async request => {
    const { body: { kind, issuer, clientId, name, secret, claim, domain, ...proof }, person, headers } = request;
    const address = findAddress(headers.origin);
    if (!address) throw new UserError('Single sign-on needs a fixed address with https://. Set SPEC_WORKFLOW_ALLOWED_HOSTS to its name.', 409);
    if (rolesByHand({ kind }) ? !domain : !claim) throw new UserError(rolesByHand({ kind }) ? 'Enter the domain of your company.' : 'Enter the claim that has the groups.');
    request.about = issuer;
    const connection: Connection = { kind, issuer: issuer.trim(), clientId: clientId.trim(), name: name.trim(), ...(rolesByHand({ kind }) ? { domain: domain!.trim().toLowerCase() } : { claim: claim!.trim() }) };
    return team().testCompany(person!.id, connection, secret, address, proof, headers.cookie);
  });

  app.post<{ Body: { roles: GroupRole[] } }>('/settings/tried', { schema: body({ roles: groupRoles }) }, async ({ person, body: { roles } }) => team().company.describeTry(person!.id, roles));

  app.put<{ Body: { roles: GroupRole[]; tested?: string } & Proof }>('/settings', { schema: body({ roles: groupRoles }, { tested: text(100), ...proof }) }, async request => {
    const { body: { roles, tested, ...proof }, person, headers } = request;
    request.about = roles.map(({ group, role }) => `${group}: ${role}`).join(', ').slice(0, 300);
    await team().setUpCompany(person!.id, { tested, roles }, proof, headers.cookie);
    void hub.checkAccess();
    return { success: true };
  });

  app.delete<{ Body: Proof }>('/settings', { schema: body({}, proof) }, async ({ body: proof, person, headers }) => {
    await team().turnCompanyOff(person!.id, proof, headers.cookie);
    void hub.checkAccess();
    return { success: true };
  });
}
