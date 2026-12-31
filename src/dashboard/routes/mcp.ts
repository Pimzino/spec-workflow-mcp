import { createMcpHandler } from '@modelcontextprotocol/server';
import { FastifyInstance } from 'fastify';
import { createServer } from '../../server.js';
import type { ProjectManager } from '../project-manager.js';

/** The MCP server for all projects. The request guard in app.ts has checked Host and Origin, which the SDK does not. */
export async function mcpRoutes(app: FastifyInstance, { projects, url }: { projects: ProjectManager; url: string }) {
  const handler = createMcpHandler(() => createServer(async projectPath => {
    // The tools and prompts require it, so a call without one never gets here
    const project = await projects.openForAgent(projectPath!);
    // The caller chooses the folder, so without onlyWorkflowFiles a review could show any file of this computer
    return { projectPath: project.projectPath, workspacePath: project.workspacePath, dashboardUrl: url, onlyWorkflowFiles: true };
  }, true), { onerror: error => console.error('MCP error:', error.message) });

  app.route({
    // The SDK refuses GET and DELETE in the way that MCP clients expect
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    exposeHeadRoute: false,
    handler: ({ method, headers, body }) =>
      handler.fetch(new Request(`${url}/mcp`, { method, headers: headers as Record<string, string> }), { parsedBody: body })
  });
  app.addHook('onClose', () => handler.close());
}
