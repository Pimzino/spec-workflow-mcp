import type {
  Activity,
  Approval,
  BatchApprovalResult,
  Decisions,
  DiffResult,
  DocumentState,
  DocumentSnapshot,
  DocumentVersion,
  LogEntries,
  ProjectInfo,
  ProjectTask,
  Result,
  SpecSummary,
  SpecTask,
  StoredDocument,
  TaskStatus,
} from './types';
import type { Discovery, DiscoveryDecision } from '../types';

/** Fired on window with the number of seconds to wait. */
export const RATE_LIMIT_EVENT = 'swm:rate-limit';

/** Fired on window when the server does not know who is asking, such as after the session ended. */
export const SIGNED_OUT_EVENT = 'swm:signed-out';

/** A way to sign in, and what it asks for. The company login has one fixed address, which may not be the one of this page. It is missing when the dashboard has another one now. */
export type SignInMethod = { method: 'local'; asksUsername: boolean } | { method: 'sso'; name: string; address?: string } | { method: 'ad' };

interface ErrorBody {
  error?: string;
  message?: string;
  setup?: boolean;
  methods?: SignInMethod[];
}

const readBody = (res: Response) => res.json().catch(() => null) as Promise<ErrorBody | null>;
const messageOf = (res: Response, body: ErrorBody | null) => body?.error ?? body?.message ?? `HTTP ${res.status}`;

const MAX_WAITS = 3;

/** Fetch that respects the request limit: it waits as long as the server asks, says so, and then tries again. */
export async function request(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.status === 401 && !url.startsWith('/api/auth/')) dispatchEvent(new Event(SIGNED_OUT_EVENT));
    if (res.status !== 429 || attempt === MAX_WAITS) return res;
    const seconds = Math.min(60, Number(res.headers.get('Retry-After')) || 5);
    dispatchEvent(new CustomEvent(RATE_LIMIT_EVENT, { detail: seconds }));
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: ErrorBody | null) {
    super(message);
  }
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await request(url);
  if (!res.ok) {
    const body = await readBody(res);
    throw new ApiError(messageOf(res, body), res.status, body);
  }
  return (await res.json()) as T;
}

/** Never throws, so a lost connection and a refused request reach the caller the same way. */
export async function send<T>(method: 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await request(url, {
      method,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!res.ok) return { ok: false, status: res.status, error: messageOf(res, await readBody(res)) };
    return { ok: true, status: res.status, data: (await res.json()) as T };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

const seg = encodeURIComponent;

export function createClient(projectId: string) {
  const base = `/api/projects/${seg(projectId)}`;
  const spec = (name: string) => `${base}/specs/${seg(name)}`;
  const approval = (id: string) => `${base}/approvals/${seg(id)}`;
  return {
    getSpecs: () => getJson<SpecSummary[]>(`${base}/specs`),
    getArchivedSpecs: () => getJson<SpecSummary[]>(`${base}/specs/archived`),
    getApprovals: () => getJson<Approval[]>(`${base}/approvals`),
    getTasks: () => getJson<ProjectTask[]>(`${base}/tasks`),
    getActivity: (limit?: number) => getJson<Activity>(`${base}/activity${limit ? `?limit=${limit}` : ''}`),
    getInfo: () => getJson<ProjectInfo>(`${base}/info`),

    getAllSpecDocuments: (name: string) => getJson<Record<string, StoredDocument>>(`${spec(name)}/all`),
    getAllArchivedSpecDocuments: (name: string) => getJson<Record<string, StoredDocument>>(`${spec(name)}/all/archived`),
    // `version` is the one the text started from, and empty for a new file. The server refuses with 409 when the file moved on.
    saveSpecDocument: (name: string, doc: string, content: string, version: string) =>
      send<DocumentState>('PUT', `${spec(name)}/${seg(doc)}`, { content, version }),
    archiveSpec: (name: string) => send<{ archivedName?: string }>('POST', `${spec(name)}/archive`, {}),
    unarchiveSpec: (name: string) => send<{ archivedName?: string }>('POST', `${spec(name)}/unarchive`, {}),
    /** `path` is inside the assets folder. The route itself starts at the folder of the spec. */
    assetUrl: (name: string, path: string, archived = false) =>
      `${spec(name)}/assets/assets/${path.split('/').map(seg).join('/')}${archived ? '?archived=true' : ''}`,

    getSpecTasksProgress: (name: string) => getJson<{ taskList: SpecTask[] }>(`${spec(name)}/tasks/progress`),
    updateTaskStatus: (name: string, taskId: string, status: TaskStatus, reason?: string) =>
      send('PUT', `${spec(name)}/tasks/${seg(taskId)}/status`, { status, ...(reason && { reason }) }),
    getImplementationLogs: (name: string, query: { taskId?: string; search?: string } = {}) => {
      const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v) as [string, string][]);
      return getJson<LogEntries>(`${spec(name)}/implementation-log${params.size ? `?${params}` : ''}`);
    },
    // The server refuses with 412 when the text is no longer the one on the page
    decideDiscovery: (name: string, logId: string, { id, summary, affects, evidence, proposal }: Discovery, decision: DiscoveryDecision) =>
      send<{ discovery: Discovery }>('PUT', `${spec(name)}/implementation-log/${seg(logId)}/discoveries/${seg(id)}`, { decision, seen: { summary, affects, evidence, proposal } }),

    approvalsAction: (id: string, action: 'approve' | 'reject' | 'needs-revision', body: object) =>
      send<{ respondedAt: string }>('POST', `${approval(id)}/${action}`, body),
    approvalsActionBatch: (ids: string[], action: 'approve' | 'reject', response?: string, versions?: Record<string, string>) =>
      send<BatchApprovalResult & { decisions: Decisions }>('POST', `${base}/approvals/batch/${action}`, { ids, response, versions }),
    approvalsUndoBatch: (decisions: Decisions) => send<BatchApprovalResult>('POST', `${base}/approvals/batch/undo`, { decisions }),
    getApprovalContent: (id: string) => getJson<{ content: string; filePath?: string; version?: string }>(`${approval(id)}/content`),
    getApprovalSnapshots: (id: string) => getJson<DocumentSnapshot[]>(`${approval(id)}/snapshots`),
    getApprovalDiff: (id: string, from: number, to: number | 'current' = 'current') =>
      getJson<DiffResult>(`${approval(id)}/diff?from=${from}&to=${to}`),

    getSteeringDocument: (name: string) => getJson<DocumentVersion>(`${base}/steering/${seg(name)}`),
    saveSteeringDocument: (name: string, content: string, version: string) =>
      send<DocumentState>('PUT', `${base}/steering/${seg(name)}`, { content, version }),
    getChangelog: (version: string) => getJson<{ content: string }>(`${base}/changelog/${seg(version)}`),
  };
}

export type Client = ReturnType<typeof createClient>;
