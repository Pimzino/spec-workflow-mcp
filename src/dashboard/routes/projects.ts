import { FastifyInstance } from 'fastify';
import { getProjectSummaries } from '../activity.js';
import type { ProjectManager } from '../project-manager.js';

/** The list of projects. Everything about one project is registered below /api/projects/:projectId. */
export async function projectRoutes(app: FastifyInstance, { projects }: { projects: ProjectManager }) {
  app.get('/list', async () => projects.getProjectsList());

  app.get('/summary', async () => getProjectSummaries(projects));

  app.post<{ Body: { projectPath: string } }>('/add', {
    schema: { body: { type: 'object', required: ['projectPath'], properties: { projectPath: { type: 'string', minLength: 1 } } } }
  }, async ({ body }) => ({ projectId: await projects.addProjectByPath(body.projectPath), success: true }));

  app.delete<{ Params: { projectId: string } }>('/:projectId', async ({ params }) => {
    await projects.removeProjectById(params.projectId);
    return { success: true };
  });
}
