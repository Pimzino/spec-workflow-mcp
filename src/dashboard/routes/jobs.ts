import { FastifyInstance } from 'fastify';
import { UserError } from '../../core/errors.js';
import { AutomationJob } from '../../types.js';
import type { JobScheduler } from '../job-scheduler.js';

interface JobRoute { Params: { jobId: string } }

// validateJob in the scheduler checks the values, because saved jobs need the same check
const newJobBody = { type: 'object', required: ['id', 'name', 'type', 'config', 'schedule'] };

/** Cleanup jobs that run on a schedule. */
export async function jobRoutes(app: FastifyInstance, { jobs }: { jobs: JobScheduler }) {
  app.get('/', async () => jobs.getAllJobs());

  app.post<{ Body: AutomationJob }>('/', { schema: { body: newJobBody } }, async ({ body }) => {
    const { id, name, type, enabled = true, config, schedule } = body;
    await jobs.addJob({ id, name, type, enabled, config: { daysOld: config?.daysOld }, schedule, createdAt: new Date().toISOString() });
    return { success: true, message: 'Job created successfully' };
  });

  app.get<JobRoute>('/:jobId', async ({ params }) => {
    const job = await jobs.getJob(params.jobId);
    if (!job) throw new UserError('Job not found', 404);
    return job;
  });

  app.put<JobRoute & { Body: Partial<AutomationJob> }>('/:jobId', { schema: { body: { type: 'object' } } }, async ({ params, body }) => {
    await jobs.updateJob(params.jobId, body);
    return { success: true, message: 'Job updated successfully' };
  });

  app.delete<JobRoute>('/:jobId', async ({ params }) => {
    await jobs.deleteJob(params.jobId);
    return { success: true, message: 'Job deleted successfully' };
  });

  app.post<JobRoute>('/:jobId/run', async ({ params }) => jobs.runJobManually(params.jobId));

  app.get<JobRoute & { Querystring: { limit?: string } }>('/:jobId/history', {
    schema: { querystring: { type: 'object', properties: { limit: { type: 'string', pattern: '^\\d{1,4}$' } } } }
  }, async ({ params, query }) => jobs.getJobExecutionHistory(params.jobId, Number(query.limit ?? 50)));

  app.get<JobRoute>('/:jobId/stats', async ({ params }) => jobs.getJobStats(params.jobId));
}
