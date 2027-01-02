import { join } from 'path';
import { FastifyInstance } from 'fastify';
import { hasCode, UserError } from '../../core/errors.js';
import { PathUtils } from '../../core/path-utils.js';
import type { DiscoveryDecision, DiscoveryInput, NewImplementationLogEntry } from '../../types.js';
import { decideDiscovery } from '../decide-discovery.js';
import { DECISIONS } from '../discoveries.js';
import { ImplementationLogManager } from '../implementation-log-manager.js';
import { type DocumentState, readIfThere, saveSpecDocument } from '../project-files.js';
import type { ProjectContext } from '../project-manager.js';
import { readSpecAsset, SPEC_ASSET_CSP } from '../spec-assets.js';
import { discoveriesSchema } from '../../tools/log-implementation.js';
import { changeTaskStatus, readTasks, TaskChange } from '../tasks.js';
import type { WebSocketHub } from '../websocket-hub.js';
import { contentBody } from './schemas.js';

const DOCUMENTS = ['requirements', 'design', 'tasks'] as const;

interface SpecRoute { Params: { name: string } }

const text = { type: 'string' };
const seenText = { type: 'object', required: ['summary', 'affects', 'evidence', 'proposal'], properties: { summary: text, affects: text, evidence: text, proposal: text } };

const implementationLogBody = {
  type: 'object',
  required: ['taskId', 'summary', 'filesModified', 'filesCreated', 'statistics', 'artifacts'],
  properties: {
    taskId: { type: 'string', minLength: 1 },
    summary: { type: 'string' },
    timestamp: { type: 'string' },
    filesModified: { type: 'array', items: { type: 'string' } },
    filesCreated: { type: 'array', items: { type: 'string' } },
    statistics: {
      type: 'object',
      required: ['linesAdded', 'linesRemoved', 'filesChanged'],
      properties: { linesAdded: { type: 'number' }, linesRemoved: { type: 'number' }, filesChanged: { type: 'number' } }
    },
    discoveries: discoveriesSchema,
    artifacts: {
      type: 'object',
      properties: Object.fromEntries(['apiEndpoints', 'components', 'functions', 'classes', 'integrations'].map(kind =>
        [kind, { type: 'array', items: { type: 'object' } }]))
    }
  }
};

function getLogs(project: ProjectContext, name: string): ImplementationLogManager {
  return new ImplementationLogManager(PathUtils.getSpecPath(project.projectPath, name), { skipUnreadable: true });
}

async function readDocuments(project: ProjectContext, specDir: string) {
  const documents = await Promise.all(DOCUMENTS.map(async document => {
    const content = await readIfThere(project, join(specDir, `${document}.md`)).catch((error: Error) => {
      console.error(`${document}.md cannot be read:`, error.stack);
      return 'unreadable' as const;
    });
    return [document, content] as const;
  }));
  return Object.fromEntries(documents);
}

/** Specs with their documents, images, tasks and implementation logs. */
export async function specRoutes(app: FastifyInstance, { hub }: { hub: WebSocketHub }) {
  app.get('/specs', async ({ project }) => project.parser.getAllSpecs());

  app.get('/specs/archived', async ({ project }) => project.parser.getAllArchivedSpecs());

  app.get<SpecRoute>('/specs/:name', async ({ project, params }) => {
    const spec = await project.parser.getSpec(params.name);
    if (!spec) throw new UserError('Spec not found', 404);
    return spec;
  });

  app.get<SpecRoute>('/specs/:name/all', async ({ project, params }) =>
    readDocuments(project, PathUtils.getSpecPath(project.projectPath, params.name)));

  app.get<SpecRoute>('/specs/:name/all/archived', async ({ project, params }) =>
    readDocuments(project, PathUtils.getArchiveSpecPath(project.projectPath, params.name)));

  app.put<{ Params: { name: string; document: string }; Body: { content: string } & Partial<DocumentState> }>('/specs/:name/:document', {
    schema: { params: { type: 'object', properties: { document: { enum: DOCUMENTS } } }, body: contentBody }
  }, async ({ project, params, body }) => {
    const path = join(PathUtils.getSpecPath(project.projectPath, params.name), `${params.document}.md`);
    return { success: true, message: 'Document saved successfully', ...await saveSpecDocument(project, path, body) };
  });

  app.get<{ Params: { name: string; '*': string }; Querystring: { archived?: string } }>('/specs/:name/assets/*', {
    schema: { querystring: { type: 'object', properties: { archived: { enum: ['true', 'false'] } } } }
  }, async ({ project, params, query }, reply) => {
    const { content, contentType } = await readSpecAsset(project, params.name, params['*'], query.archived === 'true');
    reply
      .type(contentType)
      .header('Content-Security-Policy', SPEC_ASSET_CSP)
      .header('Cache-Control', 'private, no-cache');
    return content;
  });

  app.post<SpecRoute>('/specs/:name/archive', async ({ project, params: { name } }) => {
    const archivedName = await project.archiveService.archiveSpec(name);
    hub.approvalsChanged(project.projectId);
    const suffix = archivedName === name ? '' : ` as '${archivedName}'`;
    return { success: true, message: `Spec '${name}' archived successfully${suffix}`, archivedName };
  });

  app.post<SpecRoute>('/specs/:name/unarchive', async ({ project, params: { name } }) => {
    await project.archiveService.unarchiveSpec(name);
    hub.approvalsChanged(project.projectId);
    return { success: true, message: `Spec '${name}' unarchived successfully` };
  });

  app.get<SpecRoute>('/specs/:name/tasks/progress', async ({ project, params: { name } }) => {
    const { parsed, lastModified } = await readTasks(project, name).catch(error => {
      throw hasCode(error, 'ENOENT', 'EACCES', 'EPERM') ? new UserError('Spec or tasks not found, or they cannot be read', 404) : error;
    });
    const { total, completed } = parsed.summary;
    return {
      total,
      completed,
      inProgress: parsed.inProgressTask,
      progress: total > 0 ? (completed / total) * 100 : 0,
      taskList: parsed.tasks,
      lastModified
    };
  });

  app.put<{ Params: { name: string; taskId: string }; Body: TaskChange }>('/specs/:name/tasks/:taskId/status', {
    schema: {
      body: {
        type: 'object',
        required: ['status'],
        properties: { status: { enum: ['pending', 'in-progress', 'completed', 'blocked'] }, reason: { type: 'string' } }
      }
    }
  }, async ({ project, params: { name, taskId }, body }) => {
    const { task, changed } = await changeTaskStatus(project, name, taskId, body);
    if (changed) hub.tasksChanged(project.projectId, name);
    const message = changed ? `Task ${taskId} status updated to ${body.status}` : `Task ${taskId} already has status ${body.status}`;
    return { success: true, message, task };
  });

  app.post<SpecRoute & { Body: Omit<NewImplementationLogEntry, 'timestamp'> & { timestamp?: string } }>('/specs/:name/implementation-log', {
    schema: { body: implementationLogBody }
  }, async ({ project, params: { name }, body }) => {
    if (!await project.parser.getSpec(name)) throw new UserError('Spec not found', 404);
    const entry = await getLogs(project, name).addLogEntry({ ...body, timestamp: body.timestamp ?? new Date().toISOString() });
    hub.logsChanged(project.projectId, name);
    return entry;
  });

  app.get<SpecRoute & { Querystring: { taskId?: string; search?: string } }>('/specs/:name/implementation-log', {
    schema: { querystring: { type: 'object', properties: { taskId: { type: 'string' }, search: { type: 'string' } } } }
  }, async ({ project, params, query }) => ({
    entries: await getLogs(project, params.name).searchLogs(query.search ?? '', query.taskId)
  }));

  app.put<{ Params: { name: string; logId: string; id: string }; Body: { decision: DiscoveryDecision; seen?: DiscoveryInput } }>('/specs/:name/implementation-log/:logId/discoveries/:id', {
    schema: { body: { type: 'object', required: ['decision'], properties: { decision: { enum: DECISIONS }, seen: seenText } } }
  }, async ({ project, params: { name, logId, id }, body }) => {
    // Pages from before an update do not say what they show
    if (!body.seen) throw new UserError('Reload the page and choose again.', 428);
    const discovery = await decideDiscovery(project, name, { logId, id, decision: body.decision, seen: body.seen });
    hub.logsChanged(project.projectId, name);
    return { success: true, discovery };
  });

  app.get<{ Params: { name: string; taskId: string } }>('/specs/:name/implementation-log/task/:taskId/stats',
    async ({ project, params }) => getLogs(project, params.name).getTaskStats(params.taskId));
}
