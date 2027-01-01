import { readFile } from 'fs/promises';
import { FastifyInstance } from 'fastify';
import { hasCode, UserError } from '../../core/errors.js';
import { packageFile } from '../../package-files.js';

const CHANGELOG = packageFile('CHANGELOG.md');

/** Release notes of one version. The path with a project is the same thing under an older address. */
export async function changelogRoutes(app: FastifyInstance) {
  for (const path of ['/api/changelog/:version', '/api/projects/:projectId/changelog/:version']) {
    app.get<{ Params: { version: string } }>(path, async ({ params: { version } }) => {
      const changelog = await readFile(CHANGELOG, 'utf-8').catch(error => {
        throw hasCode(error, 'ENOENT') ? new UserError('Changelog file not found', 404) : error;
      });
      const section = changelog.split(/^(?=## \[)/m).find(part => part.toLowerCase().startsWith(`## [${version.toLowerCase()}]`));
      if (!section) throw new UserError(`Changelog for version ${version} not found`, 404);
      return { content: section.trim() };
    });
  }
}
