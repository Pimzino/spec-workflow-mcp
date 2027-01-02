import { FastifyInstance, FastifyRequest } from 'fastify';
import { UserError } from '../../core/errors.js';
import type { Auth } from '../access.js';
import type { ApprovalComment, ApprovalRequest, Recorder } from '../approval-storage.js';
import type { ReviewRecord } from '../review-history.js';
import type { WebSocketHub } from '../websocket-hub.js';

const STATUS_BY_ACTION = { approve: 'approved', reject: 'rejected', 'needs-revision': 'needs-revision' } as const;
type Action = keyof typeof STATUS_BY_ACTION;

/** Why a decision was not recorded, for the entries of a batch */
const REASON_BY_STATUS: Record<number, string> = { 404: 'gone', 409: 'changed', 410: 'missing', 412: 'open', 422: 'decided', 423: 'unreadable', 428: 'unknown', 503: 'unrecorded', 504: 'busy', 507: 'readOnly' };

const MAX_BATCH_SIZE = 100;
const id = { type: 'string', maxLength: 200, pattern: '^[a-zA-Z0-9_-]+$' };
const ids = { type: 'array', minItems: 1, maxItems: MAX_BATCH_SIZE, items: id };
/** When each review was decided. That names the decision, so an undo cannot take back a later one. */
const decisions = { type: 'object', minProperties: 1, maxProperties: MAX_BATCH_SIZE, propertyNames: id, additionalProperties: { type: 'string' } };

const decisionBody = {
  type: ['object', 'null'],
  properties: {
    response: { type: 'string' },
    annotations: { type: 'string' },
    version: { type: 'string' },
    comments: {
      type: 'array',
      items: {
        type: 'object',
        required: ['type', 'comment'],
        properties: {
          type: { enum: ['selection', 'general'] },
          ...Object.fromEntries(['id', 'comment', 'selectedText', 'timestamp'].map(key => [key, { type: 'string' }])),
          ...Object.fromEntries(['startOffset', 'endOffset', 'lineNumber'].map(key => [key, { type: 'number' }]))
        }
      }
    }
  }
};

interface ApprovalRoute { Params: { id: string } }

/** Runs a change for every id. One failure does not stop the others. */
async function runBatch(ids: string[], change: (id: string) => Promise<ApprovalRequest>) {
  const changed: ApprovalRequest[] = [];
  const failed: { id: string; error: string; reason?: string }[] = [];
  let stuck: UserError | undefined;
  for (const id of ids) {
    try {
      // The next one would wait for just as long
      if (stuck) throw stuck;
      changed.push(await change(id));
    } catch (error) {
      if (error instanceof UserError && error.statusCode === 504) stuck = error;
      if (!(error instanceof UserError)) console.error(`Approval ${id} failed:`, error);
      failed.push({
        id,
        error: error instanceof UserError ? error.message : 'Internal server error',
        ...(error instanceof UserError && { reason: REASON_BY_STATUS[error.statusCode] })
      });
    }
  }
  return { success: failed.length === 0, total: ids.length, succeeded: changed.map(({ id }) => id), failed, changed };
}

/** Review requests with their decisions and document versions. */
export async function approvalRoutes(app: FastifyInstance, { hub, auth }: { hub: WebSocketHub; auth: Auth }) {
  /** Remembers who did it. One for each request: a locked history makes everybody wait for seconds, so the rest of a batch does not try again. */
  const recorder = ({ project, person }: Pick<FastifyRequest, 'project' | 'person'>, action: ReviewRecord['action']): Recorder | undefined => {
    const { history } = auth;
    let refused: unknown;
    return history && (approval => {
      if (refused) throw refused;
      try {
        return history.add(project.approvalStorage.projectPath, action, approval, person!);
      } catch (error) {
        throw refused = error;
      }
    });
  };

  app.get('/approvals', async ({ project }) => project.approvalStorage.getAllPendingApprovals());

  app.get<ApprovalRoute>('/approvals/:id/content', async ({ project, params }) => {
    const approval = await project.approvalStorage.getApproval(params.id);
    if (!approval) throw new UserError('Approval not found or no file path', 404);
    const file = await project.approvalStorage.readApprovalFile(approval.filePath);
    if (!file) throw new UserError(`File not found in project: ${approval.filePath}`, 404);
    return { content: file.content, filePath: file.filePath, version: file.version };
  });

  app.post<{ Params: { id: string; action: Action }; Body?: { response?: string; annotations?: string; comments?: ApprovalComment[]; version?: string } }>(
    '/approvals/:id/:action', {
      schema: { params: { type: 'object', properties: { action: { enum: Object.keys(STATUS_BY_ACTION) } } }, body: decisionBody }
    }, async request => {
      const { project, params: { id, action }, body } = request;
      const { response, annotations, comments, version } = body ?? {};
      const status = STATUS_BY_ACTION[action];
      const { respondedAt } = await project.approvalStorage.updateApproval(id, status, response, annotations, comments, version, recorder(request, status));
      return { success: true, respondedAt };
    });

  app.post<{ Body: { decisions: Record<string, string> } }>('/approvals/batch/undo', {
    schema: { body: { type: 'object', required: ['decisions'], properties: { decisions } } }
  }, async request => {
    const { project, body } = request;
    const record = recorder(request, 'undone');
    const { changed: _, ...result } = await runBatch(Object.keys(body.decisions), id =>
      project.approvalStorage.revertToPending(id, body.decisions[id]!, record));
    const { succeeded } = result;
    if (succeeded.length > 0) {
      hub.sendToProject(project.projectId, { type: 'batch-approval-undo', ids: succeeded, count: succeeded.length });
    }
    return result;
  });

  app.post<{ Params: { action: 'approve' | 'reject' }; Body: { ids: string[]; response?: string; versions?: Record<string, string> } }>('/approvals/batch/:action', {
    schema: {
      params: { type: 'object', properties: { action: { enum: ['approve', 'reject'] } } },
      body: { type: 'object', required: ['ids'], properties: { ids, response: { type: 'string' }, versions: { type: 'object', additionalProperties: { type: 'string' } } } }
    }
  }, async request => {
    const { project, params: { action }, body } = request;
    const response = body.response || `Batch ${action}d`;
    const status = STATUS_BY_ACTION[action];
    const record = recorder(request, status);
    const versions = new Map(Object.entries(body.versions ?? {}));
    const { changed, ...result } = await runBatch(body.ids, async id => {
      // Whoever names versions has read something. Then a document without one was not seen.
      if (action === 'approve' && body.versions && !versions.has(id)) throw new UserError('The version of this document is unknown. Open the review to decide.', 428);
      return project.approvalStorage.updateApproval(id, status, response, undefined, undefined, versions.get(id), record);
    });
    const { succeeded } = result;
    if (succeeded.length > 0) {
      hub.sendToProject(project.projectId, { type: 'batch-approval-update', action, ids: succeeded, count: succeeded.length });
    }
    return { ...result, decisions: Object.fromEntries(changed.map(({ id, respondedAt }) => [id, respondedAt])) };
  });

  app.get<ApprovalRoute>('/approvals/:id/snapshots', async ({ project, params }) => project.approvalStorage.getSnapshots(params.id));

  app.get<{ Params: { id: string; version: string } }>('/approvals/:id/snapshots/:version', {
    schema: { params: { type: 'object', properties: { version: { type: 'string', pattern: '^\\d+$' } } } }
  }, async ({ project, params: { id, version } }) => {
    const snapshot = await project.approvalStorage.getSnapshot(id, Number(version));
    if (!snapshot) throw new UserError(`Snapshot version ${version} not found`, 404);
    return snapshot;
  });

  app.get<ApprovalRoute & { Querystring: { from: string; to?: string } }>('/approvals/:id/diff', {
    schema: {
      querystring: {
        type: 'object',
        required: ['from'],
        properties: { from: { type: 'string', pattern: '^\\d+$' }, to: { type: 'string', pattern: '^(\\d+|current)$' } }
      }
    }
  }, async ({ project, params, query: { from, to = 'current' } }) =>
    project.approvalStorage.compareSnapshots(params.id, Number(from), to === 'current' ? to : Number(to)));

  app.post<ApprovalRoute>('/approvals/:id/snapshot', async ({ project, params }) => {
    await project.approvalStorage.captureSnapshot(params.id, 'manual');
    return { success: true, message: 'Snapshot captured successfully' };
  });
}
