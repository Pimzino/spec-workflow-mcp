import { join } from 'path';
import { FastifyInstance } from 'fastify';
import { hasCode } from '../../core/errors.js';
import { PathUtils } from '../../core/path-utils.js';
import { type DocumentState, readProjectFile, saveSteeringDocument } from '../project-files.js';
import type { ProjectContext } from '../project-manager.js';
import { contentBody } from './schemas.js';

const params = { type: 'object', properties: { name: { enum: ['product', 'tech', 'structure'] } } };

interface SteeringRoute { Params: { name: string } }

function getDocumentPath(project: ProjectContext, name: string): string {
  return join(PathUtils.getSteeringPath(project.projectPath), `${name}.md`);
}

/** Steering documents: product, tech and structure. */
export async function steeringRoutes(app: FastifyInstance) {
  app.get<SteeringRoute>('/steering/:name', { schema: { params } }, async ({ project, params }) =>
    // A document that does not exist yet opens as an empty one
    readProjectFile(project, getDocumentPath(project, params.name))
      .catch(error => {
        if (!hasCode(error, 'ENOENT')) throw error;
        return { content: '', lastModified: new Date().toISOString(), version: '' };
      }));

  app.put<SteeringRoute & { Body: { content: string } & Partial<DocumentState> }>('/steering/:name', { schema: { params, body: contentBody } },
    async ({ project, params, body }) => {
      const saved = await saveSteeringDocument(project, getDocumentPath(project, params.name), body);
      return { success: true, message: 'Steering document saved successfully', ...saved };
    });
}
