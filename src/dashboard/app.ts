import { fileURLToPath } from 'url';
import fastifyCors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import fastify, { FastifyInstance } from 'fastify';
import { DASHBOARD_TEST_MESSAGE } from '../core/dashboard-session.js';
import { UserError } from '../core/errors.js';
import { createRequestGuard, getAllowedHostsFromEnv, validatePathParams } from '../core/request-guard.js';
import { AuditLogger, createSecurityHeadersMiddleware, getCorsConfig, RateLimiter } from '../core/security-utils.js';
import { SecurityConfig } from '../types.js';
import { handleError, registerNotFoundHandler } from './errors.js';
import { getActivity, getAllTasks } from './activity.js';
import type { JobScheduler } from './job-scheduler.js';
import type { ProjectContext, ProjectManager } from './project-manager.js';
import { approvalRoutes } from './routes/approvals.js';
import { changelogRoutes } from './routes/changelog.js';
import { jobRoutes } from './routes/jobs.js';
import { mcpRoutes } from './routes/mcp.js';
import { projectRoutes } from './routes/projects.js';
import { specRoutes } from './routes/specs.js';
import { startAtLoginRoutes } from './routes/start-at-login.js';
import { steeringRoutes } from './routes/steering.js';
import { getRunningVersion, LatestVersion } from './version.js';
import type { WebSocketHub } from './websocket-hub.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set for every route below /api/projects/:projectId. */
    project: ProjectContext;
  }
}

export interface AppOptions {
  projects: ProjectManager;
  jobs: JobScheduler;
  hub: WebSocketHub;
  security: SecurityConfig;
  port: number;
  /** Where people and agents reach this server. */
  url: string;
  publicDir?: string;
}

/** Puts the HTTP server together. It does not listen yet. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { projects, jobs, hub, security, port, url } = options;
  const app = fastify({
    logger: false,
    // A tab with a slow request must not hold up the shutdown
    forceCloseConnections: true,
    // Percent-encoded names in other scripts are much longer than they look
    routerOptions: { maxParamLength: 2000 },
    // Check what was sent instead of converting it
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } }
  });
  app.setErrorHandler(handleError);

  // Must come first, so nothing else runs for a request from another site
  app.addHook('onRequest', createRequestGuard(security.allowedOrigins, getAllowedHostsFromEnv()));
  app.addHook('preValidation', validatePathParams);

  const cors = getCorsConfig(security);
  if (cors) await app.register(fastifyCors, cors);
  app.addHook('onRequest', createSecurityHeadersMiddleware(port));
  if (security.rateLimitEnabled) {
    const rateLimiter = new RateLimiter(security);
    const limit = rateLimiter.middleware();
    app.addHook('onRequest', async (request, reply) => {
      // One page of the UI loads about 20 files. Counting them would use up the limit after a few pages.
      // All agents on this computer have the same address, so with a limit they would block each other and the UI.
      // Who asks for /api/test wants to know whether the dashboard runs, and "too many requests" would look like a no.
      if (!['/*', '/mcp', '/api/test'].includes(request.routeOptions.url ?? '')) return limit(request, reply);
    });
    app.addHook('onClose', async () => rateLimiter.stop());
  }
  if (security.auditLogEnabled) {
    const auditLogger = new AuditLogger(security);
    await auditLogger.initialize();
    app.addHook('onRequest', auditLogger.middleware());
    app.addHook('onClose', () => auditLogger.flush());
  }

  await app.register(fastifyStatic, { root: options.publicDir ?? fileURLToPath(new URL('public', import.meta.url)) });
  registerNotFoundHandler(app);
  app.get('/favicon.ico', (_request, reply) => { reply.sendFile('favicon.svg'); });

  await app.register(fastifyWebsocket);
  app.get<{ Querystring: { projectId?: string } }>('/ws', {
    websocket: true,
    schema: { querystring: { type: 'object', properties: { projectId: { type: 'string' } } } }
  }, (socket, request) => hub.connect(socket, request.query.projectId));

  app.get('/api/test', async () => ({ message: DASHBOARD_TEST_MESSAGE }));
  await app.register(mcpRoutes, { projects, url });
  await app.register(startAtLoginRoutes, { port });
  await app.register(jobRoutes, { prefix: '/api/jobs', jobs });
  await app.register(changelogRoutes);
  await app.register(projectRoutes, { prefix: '/api/projects', projects });
  await app.register(async scope => registerProjectScope(scope, projects, hub), { prefix: '/api/projects/:projectId' });
  return app;
}

/** Routes about one project. They find it in request.project; an unknown project never gets that far. */
async function registerProjectScope(scope: FastifyInstance, projects: ProjectManager, hub: WebSocketHub): Promise<void> {
  scope.decorateRequest('project');
  scope.addHook<{ Params: { projectId: string } }>('preValidation', async request => {
    const project = projects.getProject(request.params.projectId);
    if (!project) throw new UserError('Project not found', 404);
    if (!project.available && request.method !== 'GET') {
      throw new UserError(`The folder of this project was not found: ${project.originalProjectPath}`, 409);
    }
    request.project = project;
  });

  const version = getRunningVersion();
  const latestVersion = new LatestVersion();
  latestVersion.get();
  scope.addHook('onClose', async () => latestVersion.stop());
  scope.get('/info', async ({ project }) => ({
    projectId: project.projectId,
    projectName: project.projectName,
    projectPath: project.originalProjectPath, // Return original path for display
    steering: await project.parser.getProjectSteeringStatus(),
    version,
    latestVersion: latestVersion.get()
  }));

  scope.get<{ Querystring: { limit?: string } }>('/activity', {
    schema: { querystring: { type: 'object', properties: { limit: { type: 'string', pattern: '^\\d{1,4}$' } } } }
  }, async ({ project, query }) => {
    const events = await getActivity(project);
    const newDiscoveries = events.reduce((sum, event) => sum + (event.type === 'task-logged' ? event.newDiscoveries : 0), 0);
    return { total: events.length, newDiscoveries, events: events.slice(0, Number(query.limit ?? 1000)) };
  });
  scope.get('/tasks', async ({ project }) => getAllTasks(project));

  await scope.register(specRoutes, { hub });
  await scope.register(steeringRoutes);
  await scope.register(approvalRoutes, { hub });
}
