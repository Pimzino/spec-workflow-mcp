import { fileURLToPath } from 'url';
import fastifyCors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import fastify, { FastifyInstance, FastifyRequest } from 'fastify';
import { DASHBOARD_TEST_MESSAGE } from '../core/dashboard-session.js';
import { UserError } from '../core/errors.js';
import { createRequestGuard, validatePathParams } from '../core/request-guard.js';
import { AuditLogger, createSecurityHeadersMiddleware, getCorsConfig, RateLimiter } from '../core/security-utils.js';
import { ownFile } from '../package-files.js';
import { SecurityConfig } from '../types.js';
import { type Auth, authorize, checkAgain, identify, requireRoles } from './access.js';
import { handleError, registerNotFoundHandler } from './errors.js';
import { getActivity, getAllTasks } from './activity.js';
import type { JobScheduler } from './job-scheduler.js';
import type { ProjectContext, ProjectManager } from './project-manager.js';
import { CALLBACK_PATH } from './providers.js';
import { approvalRoutes } from './routes/approvals.js';
import { authRoutes } from './routes/auth.js';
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
  auth: Auth;
  allowedHosts: readonly string[];
  inContainer: boolean;
  port: number;
  /** Where people and agents reach this server. */
  url: string;
  publicDir?: string;
}

const UNLIMITED = ['/*', '/mcp', '/api/test', '/api/auth/session', '/api/auth/link', '/api/auth/link/person', '/api/auth/sso', CALLBACK_PATH];
const isUnlimited = (request: FastifyRequest) => UNLIMITED.includes(request.routeOptions.url ?? '');

/** Puts the HTTP server together. It does not listen yet. */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { projects, jobs, hub, security, auth, allowedHosts, inContainer, port, url } = options;
  const app = fastify({
    logger: false,
    // A tab with a slow request must not hold up the shutdown
    forceCloseConnections: true,
    requestTimeout: 60_000,
    // Percent-encoded names in other scripts are much longer than they look
    routerOptions: { maxParamLength: 2000 },
    // Check what was sent instead of converting it
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } }
  });
  app.setErrorHandler(handleError);
  requireRoles(app);

  // Must come first, so nothing else runs for a request from another site
  app.addHook('onRequest', createRequestGuard({ allowedOrigins: security.allowedOrigins, allowedHosts, auth, inContainer }));
  app.addHook('preValidation', validatePathParams);

  const cors = getCorsConfig(security);
  if (cors) await app.register(fastifyCors, cors);
  app.addHook('onRequest', createSecurityHeadersMiddleware(port));
  app.addHook('onRequest', async (request, reply) => {
    // A proxy or a tunnel must not keep answers that were meant for one person
    if (request.routeOptions.url?.startsWith('/api/')) reply.header('Cache-Control', 'private, no-store');
  });
  app.decorateRequest('person', null);
  app.decorateRequest('about');
  app.addHook('onRequest', identify(auth));
  if (security.rateLimitEnabled) {
    const rateLimiter = new RateLimiter(security);
    // Behind a tunnel, all visitors have one address. So people and browsers that are known count on their own.
    const limit = rateLimiter.middleware(({ person, headers, ip }) => person?.id || auth.accounts?.findDevice(headers.cookie)?.id || ip);
    app.addHook('onRequest', async (request, reply) => {
      // One page of the UI loads about 20 files. Counting them would use up the limit after a few pages.
      // All agents on this computer have the same address, so with a limit they would block each other and the UI.
      // Who asks for /api/test wants to know whether the dashboard runs, and "too many requests" would look like a no.
      // A link and its page must work while a stranger uses up the limit. The code cannot be guessed.
      const isStranger = request.routeOptions.url === '/mcp' && !request.person;
      if (!isUnlimited(request) || isStranger) return limit(request, reply);
    });
    app.addHook('onClose', async () => rateLimiter.stop());
  }
  if (security.auditLogEnabled) {
    const auditLogger = new AuditLogger(security);
    await auditLogger.initialize();
    app.addHook('onRequest', auditLogger.middleware(isUnlimited));
    app.addHook('onClose', () => auditLogger.flush());
  }
  app.addHook('onRequest', authorize(auth));
  app.addHook('preHandler', checkAgain(auth));

  await app.register(fastifyStatic, { root: options.publicDir ?? fileURLToPath(ownFile('dashboard/public')) });
  registerNotFoundHandler(app);
  app.get('/favicon.ico', (_request, reply) => { reply.sendFile('favicon.svg'); });

  // Pages send nothing here
  await app.register(fastifyWebsocket, { options: { maxPayload: 1024 } });
  app.get<{ Querystring: { projectId?: string } }>('/ws', {
    websocket: true,
    schema: { querystring: { type: 'object', properties: { projectId: { type: 'string' } } } }
  }, (socket, request) => hub.connect(socket, request.query.projectId, async () => {
    const person = await auth.findPerson(request);
    return person?.id === request.person!.id && person.role === request.person!.role;
  }));

  app.get('/api/test', async () => ({ message: DASHBOARD_TEST_MESSAGE, pid: process.pid }));
  await app.register(authRoutes, { prefix: '/api/auth', auth, hub, url, allowedHosts });
  await app.register(mcpRoutes, { projects, url, auth });
  await app.register(startAtLoginRoutes, { port });
  await app.register(jobRoutes, { prefix: '/api/jobs', jobs });
  await app.register(changelogRoutes);
  await app.register(projectRoutes, { prefix: '/api/projects', projects });
  await app.register(async scope => registerProjectScope(scope, projects, hub, auth), { prefix: '/api/projects/:projectId' });
  return app;
}

/** Routes about one project. They find it in request.project; an unknown project never gets that far. */
async function registerProjectScope(scope: FastifyInstance, projects: ProjectManager, hub: WebSocketHub, auth: Auth): Promise<void> {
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
    const events = await getActivity(project, auth.history);
    const newDiscoveries = events.reduce((sum, event) => sum + (event.type === 'task-logged' ? event.newDiscoveries : 0), 0);
    return { total: events.length, newDiscoveries, events: events.slice(0, Number(query.limit ?? 1000)) };
  });
  scope.get('/tasks', async ({ project }) => getAllTasks(project));

  await scope.register(specRoutes, { hub });
  await scope.register(steeringRoutes);
  await scope.register(approvalRoutes, { hub, auth });
}
