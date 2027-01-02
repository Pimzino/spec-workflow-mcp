import { PathUtils } from '../core/path-utils.js';
import { ImplementationLogManager } from './implementation-log-manager.js';
import type { ProjectContext, ProjectManager } from './project-manager.js';
import { matches, type ReviewHistory, type ReviewRecord } from './review-history.js';
import { readTasks } from './tasks.js';

const DOCUMENTS = ['requirements', 'design', 'tasks'] as const;

interface ReviewEvent {
  approvalId: string;
  title: string;
  specName?: string;
  /** Only with accounts. Null when nobody knows. */
  who?: { person: string; agent: string | null } | null;
  /** An agent has deleted the review after use. */
  gone?: boolean;
}

export type ActivityEvent = { at: string } & (
  | { type: 'document-changed'; specName: string; document: (typeof DOCUMENTS)[number] }
  | ReviewEvent & { type: 'review-requested'; pending: boolean }
  | ReviewEvent & { type: 'review-decided'; status: string }
  | { type: 'task-logged'; logId: string; specName: string; taskId: string; summary: string; linesAdded: number; linesRemoved: number; files: number; discoveries: number; newDiscoveries: number; planChanges: number }
);

/** Everything that left a trace in the files of a project, newest first. With accounts, also who asked for reviews and decided. */
export async function getActivity({ parser, approvalStorage, projectPath }: ProjectContext, history?: ReviewHistory): Promise<ActivityEvent[]> {
  await history?.finishAll(approvalStorage).catch(error => console.error('The history has entries that are not finished:', error));
  const [specs, approvals] = await Promise.all([parser.getAllSpecs(), approvalStorage.getAllApprovals()]);
  const events: ActivityEvent[] = [];

  for (const { name, phases } of specs) {
    for (const document of DOCUMENTS) {
      const at = phases[document].lastModified;
      if (at) events.push({ type: 'document-changed', at, specName: name, document });
    }
  }
  const records = history?.list(approvalStorage.projectPath) ?? [];
  const files = new Map(approvals.map(approval => [approval.id, approval]));
  const ofSpec = ({ category, categoryName }: Pick<ReviewRecord, 'category' | 'categoryName'>) => category === 'spec' && { specName: categoryName };
  for (const record of records) {
    const { approvalId, title, action, at, person, agent } = record;
    const file = files.get(approvalId);
    const about = { at, approvalId, title, ...ofSpec(record), who: { person, agent }, gone: !file };
    events.push(action === 'requested' ? { type: 'review-requested', ...about, pending: file?.status === 'pending' } : { type: 'review-decided', ...about, status: action });
  }
  // What the files say on top of that was not recorded. A file that somebody changed no longer matches, so it does not get a name.
  for (const approval of approvals) {
    const { id, title, status, createdAt, respondedAt } = approval;
    const about = { approvalId: id, title, ...ofSpec(approval), ...(history && { who: null }) };
    const known = records.filter(({ approvalId }) => approvalId === id);
    if (!matches(known.find(({ action }) => action === 'requested'), approval)) events.push({ type: 'review-requested', at: createdAt, ...about, pending: status === 'pending' });
    if (respondedAt && status !== 'pending' && !matches(known.filter(({ action }) => action !== 'requested').at(-1), approval)) events.push({ type: 'review-decided', at: respondedAt, ...about, status });
  }
  for (const { name } of specs) {
    const logs = await new ImplementationLogManager(PathUtils.getSpecPath(projectPath, name), { skipUnreadable: true }).getAllLogs();
    for (const { id, taskId, timestamp, summary, statistics, filesModified, filesCreated, discoveries = [] } of logs) {
      events.push({
        type: 'task-logged', at: timestamp, logId: id, specName: name, taskId, summary,
        linesAdded: statistics.linesAdded, linesRemoved: statistics.linesRemoved, files: filesModified.length + filesCreated.length,
        discoveries: discoveries.length, newDiscoveries: discoveries.filter(({ decision }) => !decision).length,
        planChanges: discoveries.filter(({ decision }) => decision === 'plan-change').length
      });
    }
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

/** The tasks of every active spec in one list. */
export async function getAllTasks(project: ProjectContext) {
  const specs = (await project.parser.getAllSpecs()).filter(spec => spec.phases.tasks.exists);
  const lists = await Promise.all(specs.map(async ({ name }) => {
    // The file may be gone since the specs were read
    const tasks = await readTasks(project, name).then(({ parsed }) => parsed.tasks, () => []);
    return tasks.map(({ id, description, status, blockedReason, files }) =>
      ({ specName: name, id, description, status, blockedReason, files }));
  }));
  return lists.flat();
}

/** One line per project for the list of all projects. */
export async function getProjectSummaries(projects: ProjectManager) {
  return Promise.all(projects.getProjectsList().map(async ({ projectId }) => {
    const project = projects.getProject(projectId);
    if (!project) return { projectId, specs: 0, pendingReviews: 0, lastActivity: null };
    const [specs, approvals] = await Promise.all([project.parser.getAllSpecs(), project.approvalStorage.getAllApprovals()]);
    const times = [...specs.map(spec => spec.lastModified), ...approvals.map(({ createdAt, respondedAt }) => respondedAt ?? createdAt)];
    return {
      projectId,
      specs: specs.length,
      pendingReviews: approvals.filter(({ status }) => status === 'pending').length,
      lastActivity: times.sort().at(-1) ?? null
    };
  }));
}
