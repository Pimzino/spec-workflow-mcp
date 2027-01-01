import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { call } from './login';
import { expect } from './test';

/** From the approved design. A route that is not here, or that the program knows and this list does not, fails the test. */
export const WHO: Record<string, 'public' | 'token' | 'viewer' | 'reviewer' | 'admin'> = {
  'POST /register': 'public',
  'GET /*': 'public', 'GET /favicon.ico': 'public', 'OPTIONS *': 'public', 'GET /api/test': 'public', 'POST /api/auth/sign-in': 'public', 'GET /api/auth/sso': 'public', 'GET /api/auth/callback/sso': 'public', 'POST /api/auth/link': 'public', 'POST /api/auth/link/person': 'public',
  'GET /mcp': 'token', 'POST /mcp': 'token', 'DELETE /mcp': 'token',
  'GET /ws': 'viewer', 'GET /api/auth/session': 'viewer', 'POST /api/auth/sign-out': 'viewer', 'POST /api/auth/password': 'viewer', 'GET /api/start-at-login': 'viewer', 'GET /api/changelog/:version': 'viewer',
  'GET /api/jobs': 'viewer', 'GET /api/jobs/:jobId': 'viewer', 'GET /api/jobs/:jobId/history': 'viewer', 'GET /api/jobs/:jobId/stats': 'viewer',
  'GET /api/projects/list': 'viewer', 'GET /api/projects/summary': 'viewer',
  'GET /api/projects/:projectId/activity': 'viewer', 'GET /api/projects/:projectId/approvals': 'viewer', 'GET /api/projects/:projectId/approvals/:id/content': 'viewer',
  'GET /api/projects/:projectId/approvals/:id/diff': 'viewer', 'GET /api/projects/:projectId/approvals/:id/snapshots': 'viewer', 'GET /api/projects/:projectId/approvals/:id/snapshots/:version': 'viewer',
  'GET /api/projects/:projectId/changelog/:version': 'viewer', 'GET /api/projects/:projectId/info': 'viewer', 'GET /api/projects/:projectId/specs': 'viewer', 'GET /api/projects/:projectId/specs/:name': 'viewer',
  'GET /api/projects/:projectId/specs/:name/all': 'viewer', 'GET /api/projects/:projectId/specs/:name/all/archived': 'viewer', 'GET /api/projects/:projectId/specs/:name/assets/*': 'viewer',
  'GET /api/projects/:projectId/specs/:name/implementation-log': 'viewer', 'GET /api/projects/:projectId/specs/:name/implementation-log/task/:taskId/stats': 'viewer',
  'GET /api/projects/:projectId/specs/:name/tasks/progress': 'viewer', 'GET /api/projects/:projectId/specs/archived': 'viewer', 'GET /api/projects/:projectId/steering/:name': 'viewer', 'GET /api/projects/:projectId/tasks': 'viewer',
  'GET /api/auth/sso/confirm': 'reviewer', 'GET /api/auth/tokens': 'reviewer', 'POST /api/auth/tokens': 'reviewer', 'DELETE /api/auth/tokens/:id': 'reviewer',
  'POST /api/projects/:projectId/approvals/:id/:action': 'reviewer', 'POST /api/projects/:projectId/approvals/:id/snapshot': 'reviewer', 'POST /api/projects/:projectId/approvals/batch/:action': 'reviewer', 'POST /api/projects/:projectId/approvals/batch/undo': 'reviewer',
  'POST /api/projects/:projectId/specs/:name/archive': 'reviewer', 'POST /api/projects/:projectId/specs/:name/unarchive': 'reviewer', 'POST /api/projects/:projectId/specs/:name/implementation-log': 'reviewer',
  'PUT /api/projects/:projectId/specs/:name/:document': 'reviewer', 'PUT /api/projects/:projectId/specs/:name/implementation-log/:logId/discoveries/:id': 'reviewer', 'PUT /api/projects/:projectId/specs/:name/tasks/:taskId/status': 'reviewer', 'PUT /api/projects/:projectId/steering/:name': 'reviewer',
  'GET /api/auth/sso/test': 'admin', 'GET /api/auth/sso/settings': 'admin', 'PUT /api/auth/sso/settings': 'admin', 'DELETE /api/auth/sso/settings': 'admin', 'POST /api/auth/sso/settings/test': 'admin', 'POST /api/auth/sso/settings/tried': 'admin',
  'GET /api/auth/ad/settings': 'admin', 'PUT /api/auth/ad/settings': 'admin', 'DELETE /api/auth/ad/settings': 'admin', 'POST /api/auth/ad/settings/test': 'admin', 'POST /api/auth/ad/settings/groups': 'admin', 'POST /api/auth/ad/settings/person': 'admin',
  'POST /api/auth/mode': 'admin', 'GET /api/auth/people': 'admin', 'POST /api/auth/people': 'admin', 'PUT /api/auth/people/:id': 'admin', 'DELETE /api/auth/people/:id': 'admin', 'POST /api/auth/people/:id/link': 'admin', 'POST /api/auth/people/:id/allow': 'admin', 'POST /api/jobs': 'admin', 'PUT /api/jobs/:jobId': 'admin', 'DELETE /api/jobs/:jobId': 'admin', 'POST /api/jobs/:jobId/run': 'admin', 'POST /api/projects/add': 'admin', 'DELETE /api/projects/:projectId': 'admin',
};
/** Signing out would end the session that the next requests need. Another test covers it. */
const SKIPPED = ['POST /api/auth/sign-out'];

/** Real requests, but about things that do not exist, so they change nothing. */
function toPath(route: string, projectId: string): string {
  return route.replace(/^\S+ /, '').replace(':projectId', route.startsWith('DELETE') ? 'none' : projectId).replace(':version', '1').replace(/:document|:name/g, 'product').replace(':action', 'approve').replace(/:\w+/g, 'none').replace('/*', '/none.png');
}

/** The program and this list must say the same. */
export async function checkList(): Promise<void> {
  const { ROUTES } = (await import(pathToFileURL(join(import.meta.dirname, '..', '..', 'dist', 'dashboard', 'access.js')).href)) as { ROUTES: Record<string, string[]> };
  expect(Object.keys(WHO).sort()).toEqual(Object.values(ROUTES).flat().sort());
  expect(WHO).toEqual(Object.fromEntries(Object.entries(ROUTES).flatMap(([who, routes]) => routes.map((route) => [route, who]))));
}

export type Visitors = Record<string, { role?: string; headers: Record<string, string> }>;

/** Sends every visitor to every route, and says where the answer does not fit the role. */
export async function askEverything(url: string, visitors: Visitors, projectId: string, hasLogin: boolean) {
  const allowed = (who: string, visitor: string, role?: string) => {
    if (!hasLogin || who === 'public') return true;
    const rank = ['viewer', 'reviewer', 'admin'].indexOf(role ?? '');
    if (visitor.startsWith('token')) return who === 'token' && rank >= 1;
    return who !== 'token' && rank >= ['viewer', 'reviewer', 'admin'].indexOf(who);
  };

  const matrix: Record<string, Record<string, number>> = {};
  const wrong: string[] = [];
  for (const [visitor, { role, headers }] of Object.entries(visitors)) {
    for (const [route, who] of Object.entries(WHO)) {
      if (SKIPPED.includes(route)) continue;
      const method = route.split(' ')[0]!;
      const extra: Record<string, string> = route === 'GET /ws' ? { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' } : {};
      const path = route === 'OPTIONS *' ? '/api/test' : toPath(route, projectId);
      const reply = await call(url, method, path, { ...headers, ...extra }, ['POST', 'PUT'].includes(method) ? {} : undefined);
      (matrix[route] ??= { })[visitor] = reply.status;
      // 401 to a wrong password is not about the route
      const refused = [401, 403].includes(reply.status) && !/^{"error":"(Wrong |Enter your own password|Confirm with )/.test(reply.body);
      if (refused === allowed(who, visitor, role)) wrong.push(`${visitor}: ${route} gave ${reply.status}`);
      if (reply.body === '{"error":"Not found"}' && path !== '/none.png') wrong.push(`${route} is not a route`);
    }
  }
  return { matrix, wrong };
}
