import type { FastifyInstance } from 'fastify';
import type { Accounts, Proof } from '../accounts.js';
import type { GroupRole } from '../group-roles.js';
import type { DirectoryRole } from '../directory-login.js';
import type { WebSocketHub } from '../websocket-hub.js';
import { body, password, proof, role, text } from './schemas.js';

const SID = { type: 'string', pattern: '^S-1-[0-9]+(-[0-9]{1,10}){1,15}$', maxLength: 200 };
/** A full name, as in the certificate. An address in numbers is in no certificate. */
const SERVER = { type: 'string', maxLength: 253, pattern: '^([A-Za-z0-9-]{1,63}\\.)+[A-Za-z][A-Za-z0-9-]{0,62}$' };
const roles = (more: Record<string, object>) => ({ type: 'array', maxItems: 100, items: { type: 'object', required: ['group', 'role', ...Object.keys(more)], additionalProperties: false, properties: { group: SID, role, ...more } } });
const tested = text(100);
const username = { ...text(100), pattern: '^[^@\\\\]+$' };

interface ConnectionBody {
  servers: string[];
  account: string;
  secret?: string;
  /** The file of the root certificate in base64, nothing for none, or missing to keep the saved one. */
  certificate?: string;
}

/** The settings of the login with Active Directory. The roles are in access.ts. */
export async function directoryRoutes(app: FastifyInstance, { team, hub }: { team: () => Accounts; hub: WebSocketHub }) {
  app.get('/settings', async () => team().describeDirectory());

  app.post<{ Body: ConnectionBody & Proof }>('/settings/test', {
    schema: body({ servers: { type: 'array', minItems: 1, maxItems: 5, items: SERVER }, account: { ...text(300), pattern: '^[^@\\s]+@[^@\\s]+$' } }, { secret: password, certificate: { type: 'string', maxLength: 30_000, pattern: '^[A-Za-z0-9+/=]*$' }, ...proof })
  }, async request => {
    const { body: { servers, password, confirmation, ...body }, person, headers } = request;
    request.about = servers.join(', ').slice(0, 300);
    return team().testDirectory(person!.id, { ...body, servers: [...new Set(servers.map(server => server.toLowerCase()))] }, { password, confirmation }, headers.cookie);
  });

  app.post<{ Body: { name: string; tested?: string } }>('/settings/groups', { schema: body({ name: { ...text(100), pattern: '\\S' } }, { tested }) }, async ({ person, body: { name, tested } }) => team().findGroups(person!.id, name.trim(), tested));

  app.post<{ Body: { username: string; roles: GroupRole[]; tested?: string } }>('/settings/person', { schema: body({ username, roles: roles({}) }, { tested }) }, async ({ person, body }) => team().tryPerson(person!.id, body));

  app.put<{ Body: { roles: DirectoryRole[]; maxTries: number; tested?: string } & Proof }>('/settings', {
    schema: body({ roles: roles({ name: text(300), path: text(2000) }), maxTries: { type: 'integer', minimum: 1, maximum: 4 } }, { tested, ...proof })
  }, async request => {
    const { body: { roles, maxTries, tested, ...proof }, person, headers } = request;
    request.about = roles.map(({ name, role }) => `${name}: ${role}`).join(', ').slice(0, 300);
    await team().setUpDirectory(person!.id, { tested, roles, maxTries }, proof, headers.cookie);
    void hub.checkAccess();
    return { success: true };
  });

  app.delete<{ Body: Proof }>('/settings', { schema: body({}, proof) }, async ({ body: proof, person, headers }) => {
    await team().turnDirectoryOff(person!.id, proof, headers.cookie);
    void hub.checkAccess();
    return { success: true };
  });
}
