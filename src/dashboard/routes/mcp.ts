import { createMcpHandler } from '@modelcontextprotocol/server';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { hasRole } from '../../core/auth-mode.js';
import { UserError } from '../../core/errors.js';
import { createServer } from '../../server.js';
import { type Auth, TOKEN_NEEDED } from '../access.js';
import type { ProjectManager } from '../project-manager.js';

/** The MCP server for all projects. The request guard in app.ts has checked Host and Origin, which the SDK does not. */
export async function mcpRoutes(app: FastifyInstance, { projects, url, auth }: { projects: ProjectManager; url: string; auth: Auth }) {
  const handler = createMcpHandler(({ authInfo }) => createServer(async projectPath => {
    // The tools and prompts require it, so a call without one never gets here.
    // Before anything looks at the folder, or the answer would tell which folders exist
    const person = authInfo!.extra!.person as NonNullable<FastifyRequest['person']>;
    if (!hasRole(person, 'admin') && !projects.isListed(projectPath!)) {
      throw new UserError('Your token works only for projects in the list of the dashboard, with the exact path that is shown there. An admin can add a project.', 403);
    }
    const project = await projects.openForAgent(projectPath!);
    // The caller chooses the folder, so without onlyWorkflowFiles a review could show any file of this computer
    return {
      projectPath: project.projectPath, workspacePath: project.workspacePath, dashboardUrl: url, onlyWorkflowFiles: true,
      recordRequest: auth.history && (approval => auth.history!.add(project.approvalStorage.projectPath, 'requested', approval, person))
    };
  }, true), { onerror: error => console.error('MCP error:', error.message) });

  app.route({
    // The SDK refuses GET and DELETE in the way that MCP clients expect
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    exposeHeadRoute: false,
    handler: ({ method, headers, body, person }) =>
      handler.fetch(new Request(`${url}/mcp`, { method, headers: headers as Record<string, string> }), {
        parsedBody: body,
        authInfo: { token: '', clientId: person!.id, scopes: [], extra: { person } }
      })
  });
  // After a 401, MCP clients try to register for OAuth, which does not exist here. They show this answer and not the first one.
  app.post('/register', (_request, reply) => reply.code(404).send({ error: TOKEN_NEEDED }));
  app.addHook('onClose', () => handler.close());
}
