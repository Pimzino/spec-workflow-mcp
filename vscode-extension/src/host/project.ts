import { promises as fs } from 'fs';
import { basename, dirname, isAbsolute, join, resolve } from 'path';
import { SpecArchiveService } from '../../../src/core/archive-service';
import { readApprovals } from '../../../src/core/approval-files';
import { checkMarkdown, NotAFileError } from '../../../src/core/document-file';
import { UserError } from '../../../src/core/errors';
import { type ParsedSpec, SpecParser } from '../../../src/core/parser';
import { PathUtils } from '../../../src/core/path-utils';
import { parseTasksFromMarkdown } from '../../../src/core/task-parser';
import { type ApprovalRequest, ApprovalStorage } from '../../../src/dashboard/approval-storage';
import { decideDiscovery } from '../../../src/dashboard/decide-discovery';
import { ImplementationLogManager } from '../../../src/dashboard/implementation-log-manager';
import { readProjectFile } from '../../../src/dashboard/project-files';
import { changeTaskStatus } from '../../../src/dashboard/tasks';
import { feedbackSummary } from '../../../src/dashboard_frontend/src/lib/feedback';
import {
  DOCUMENTS,
  type Decision,
  type DiscoveryDecision,
  type DiscoveryInput,
  type DocumentName,
  type ImplementationLogEntry,
  type ParsedTask,
  type ProjectState,
  type Review,
  type SpecRef,
  type SpecSummary,
  STEERING_DOCUMENTS,
  type SteeringDocument,
  type SteeringName,
  type TaskStatus,
} from '../shared/protocol';
import { moveTo, type ReviewComment, readComments } from './comments';

export interface ReviewDocument {
  path: string;
  content: string;
  /** Made from the content, by the server code. */
  version: string;
}

export interface ReviewRequest {
  id: string;
  title: string;
  comments: ReviewComment[];
  document: ReviewDocument | null;
  /** Of the document. Empty when there is none, and missing when nobody can tell. */
  version: string | undefined;
  /** Why there is no document. */
  problem?: UserError;
}

/** The agent has written another text since the person was asked. */
export class DocumentChanged extends Error {}

/** What an undo needs. */
export interface Decided {
  id: string;
  title: string;
  respondedAt?: string;
  comments: ReviewComment[];
}

/** The folder that holds .spec-workflow. People also set the path of .spec-workflow itself, because the setting used to ask for that. */
export function resolveFolder(setting: string, workspaceFolder: string | undefined): string | null {
  const custom = setting.trim();
  if (!custom) return workspaceFolder ?? null;
  if (!isAbsolute(custom) && !workspaceFolder) return null;
  const folder = resolve(workspaceFolder ?? '', custom);
  return basename(folder) === '.spec-workflow' ? dirname(folder) : folder;
}

/** Reads and changes the specs of one folder. The rules for files are those of the MCP server, because it is the same code. */
export class Project {
  private readonly storage: ApprovalStorage;
  private readonly archiveService: SpecArchiveService;
  private readonly parser: SpecParser;
  private readonly bases: string[];
  private readonly folders: { projectPath: string; workspacePath: string };

  constructor(
    readonly folder: string,
    private readonly custom = false,
    /** Whether it is a folder that is open in the window. */
    private readonly isOpen = true,
  ) {
    this.storage = new ApprovalStorage(folder);
    this.archiveService = new SpecArchiveService(folder);
    this.parser = new SpecParser(folder);
    this.bases = PathUtils.getProjectBases(folder);
    this.folders = { projectPath: folder, workspacePath: folder };
  }

  async getState(selected: SpecRef | null): Promise<ProjectState> {
    const found = await fs.stat(PathUtils.getWorkflowRoot(this.folder)).then((stats) => stats.isDirectory(), () => false);
    const [specs, archived, reviews, steering] = await Promise.all([this.parser.getAllSpecs(), this.parser.getAllArchivedSpecs(), this.getReviews(), this.getSteering()]);
    // A spec can move between the two lists while it is selected
    const list = selected?.archived ? archived : specs;
    const logs = new Map(await Promise.all(specs.map(async ({ name }) => [name, await this.getLogs({ name, archived: false })] as const)));
    const current = selected && list.some((spec) => spec.name === selected.name) ? selected : null;
    return {
      folder: { path: this.folder, custom: this.custom, isOpen: this.isOpen, found },
      specs: specs.map((spec) => ({ ...summarize(spec), newDiscoveries: countNew(logs.get(spec.name)) })).sort(newestFirst),
      archived: archived.map(summarize).sort(newestFirst),
      reviews,
      steering,
      selected: current && { ...current, tasks: await this.getTasks(current), logs: (!current.archived && logs.get(current.name)) || (await this.getLogs(current)) },
    };
  }

  private async getLogs(ref: SpecRef): Promise<ImplementationLogEntry[]> {
    try {
      return await new ImplementationLogManager(this.specPath(ref)).getAllLogs();
    } catch {
      // Also for a name that is not allowed: one such spec must not hide the others
      return [];
    }
  }

  async getTasks(ref: SpecRef): Promise<ParsedTask[]> {
    try {
      return parseTasksFromMarkdown((await readProjectFile(this.folders, join(this.specPath(ref), 'tasks.md'))).content).tasks;
    } catch {
      return [];
    }
  }

  private async getReviews(): Promise<Review[]> {
    const approvals = await this.storage.getAllPendingApprovals();
    return approvals.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((approval) => {
      const document = approval.filePath.match(/specs[\\/][^\\/]+[\\/](requirements|design|tasks)\.md$/)?.[1] as DocumentName | undefined;
      return {
        id: approval.id,
        title: approval.title,
        createdAt: approval.createdAt,
        kind: document ?? (approval.category === 'steering' ? 'steering' : null),
        group: approval.categoryName ?? '',
        comments: readComments(approval.comments).length,
      };
    });
  }

  private async getSteering(): Promise<SteeringDocument[]> {
    const approvalsDir = PathUtils.getSpecApprovalPath(this.folder, 'steering');
    const approvals = await readApprovals(approvalsDir, this.bases);
    return Promise.all(
      STEERING_DOCUMENTS.map(async (name): Promise<SteeringDocument> => {
        const file = await readProjectFile(this.folders, this.steeringPath(name)).catch(() => null);
        if (!file) return { name, status: 'missing' };
        const waiting = approvals.some((approval) => approval.status === 'pending' && basename(approval.filePath.replaceAll('\\', '/')) === `${name}.md`);
        return { name, status: waiting ? 'in-review' : 'written', lastModified: file.lastModified };
      }),
    );
  }

  private specPath({ name, archived }: SpecRef): string {
    PathUtils.validateSimplePathSegment(name, 'spec name');
    return archived ? PathUtils.getArchiveSpecPath(this.folder, name) : PathUtils.getSpecPath(this.folder, name);
  }

  private steeringPath(name: SteeringName): string {
    return join(PathUtils.getSteeringPath(this.folder), `${name}.md`);
  }

  /** The path to open. Fails when there is no such file, or when it is a link that leads out of the project or to another kind of file. */
  private async openable(path: string): Promise<string> {
    const realPath = await PathUtils.resolveRealPathWithinBases(path, this.bases);
    if (!(await fs.stat(checkMarkdown(realPath))).isFile()) throw new NotAFileError(`Not a regular file: ${path}`);
    return path;
  }

  async documentPath(ref: SpecRef, document: DocumentName): Promise<string> {
    return this.openable(join(this.specPath(ref), `${document}.md`));
  }

  /** The document the work is at. */
  async currentDocumentPath(ref: SpecRef): Promise<string | null> {
    for (const document of DOCUMENTS.toReversed()) {
      const path = await this.documentPath(ref, document).catch(() => null);
      if (path) return path;
    }
    return null;
  }

  steeringDocumentPath(name: SteeringName): Promise<string> {
    return this.openable(this.steeringPath(name));
  }

  setTaskStatus(spec: string, task: string, status: TaskStatus, reason?: string) {
    PathUtils.validateSimplePathSegment(spec, 'spec name');
    return changeTaskStatus(this.folders, spec, task, { status, reason });
  }

  decideDiscovery(spec: string, logId: string, id: string, decision: DiscoveryDecision, seen: DiscoveryInput) {
    PathUtils.validateSimplePathSegment(spec, 'spec name');
    return decideDiscovery(this.folders, spec, { logId, id, decision, seen });
  }

  archive(spec: string): Promise<string> {
    PathUtils.validateSimplePathSegment(spec, 'spec name');
    return this.archiveService.archiveSpec(spec);
  }

  restore(spec: string): Promise<void> {
    PathUtils.validateSimplePathSegment(spec, 'spec name');
    return this.archiveService.unarchiveSpec(spec);
  }

  private async getPending(id: string): Promise<ApprovalRequest> {
    PathUtils.validateSimplePathSegment(id, 'review');
    const approval = await this.storage.getApproval(id);
    if (!approval) throw new UserError('This review does not exist any more', 404);
    if (approval.status !== 'pending') throw new UserError('This review already has a decision', 422);
    return approval;
  }

  /** A review can outlive its document, or the document cannot be read. The request can still be rejected then. */
  async getRequest(id: string): Promise<ReviewRequest> {
    const approval = await this.getPending(id);
    const request = { id, title: approval.title, comments: readComments(approval.comments), document: null };
    try {
      const file = await this.storage.readApprovalFile(approval.filePath);
      if (!file) return { ...request, version: '', problem: new UserError(`File not found in project: ${approval.filePath}`, 400, ['host.notInProject', { path: approval.filePath }]) };
      const { filePath: path, content, version } = file;
      return { ...request, version, document: { path, content, version } };
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return { ...request, version: undefined, problem: error };
    }
  }

  async getReview(id: string): Promise<{ id: string; title: string; comments: ReviewComment[] } & ReviewDocument> {
    const { document, problem, ...request } = await this.getRequest(id);
    if (!document) throw problem;
    return { ...request, ...document };
  }

  /** Returns what is saved now, with the comments of other windows. */
  async changeComments(id: string, change: (current: ReviewComment[]) => ReviewComment[]): Promise<ReviewComment[]> {
    PathUtils.validateSimplePathSegment(id, 'review');
    let saved: ReviewComment[] = [];
    await this.storage.changeComments(id, (current) => (saved = change(readComments(current))));
    return saved;
  }

  /**
   * The agent reads `response`, `annotations` and `comments`. They have the same form as in the dashboard.
   * `version` names the text the person decides about. The server code refuses any other text, and keeps a
   * snapshot of exactly this one. That is how the document stays approved in a copy of the project.
   */
  async decide(id: string, decision: Decision, version: ReviewRequest['version'], note = ''): Promise<Decided> {
    const { title, comments, document, problem } = await this.getRequest(id);
    if (decision !== 'reject') {
      if (!document) throw problem;
      // There was nothing to read when the person was asked
      if (!version) throw new DocumentChanged(title);
    }
    const record = (...args: [status: 'approved' | 'rejected' | 'needs-revision', response: string, annotations?: string, comments?: ReviewComment[]]) =>
      this.storage.updateApproval(id, args[0], args[1], args[2], args[3], version).catch((error: unknown) => {
        throw error instanceof UserError && error.statusCode === 409 ? new DocumentChanged(title) : error;
      });
    // What an undo brings back
    let written = comments;
    if (decision === 'approve') await record('approved', 'Approved in VS Code', undefined, []);
    else if (decision === 'reject') await record('rejected', note);
    else {
      const timestamp = new Date().toISOString();
      // The text may have moved since the comments were written
      const placed = comments.map((comment) => (document ? moveTo(comment, document.content) : comment));
      written = note ? [{ id: `comment_${Date.now()}`, type: 'general', comment: note, timestamp }, ...placed] : placed;
      if (written.length === 0) throw new UserError('Write what should change first', 400, ['host.required']);
      const summary = feedbackSummary(written);
      await record('needs-revision', summary, JSON.stringify({ decision, comments: written, summary, timestamp }, null, 2), written);
    }
    return { id, title, comments: written, respondedAt: (await this.storage.getApproval(id))?.respondedAt };
  }

  /** Only takes back the decision it belongs to, not one that somebody made later. */
  async undo({ id, respondedAt, comments }: Decided): Promise<void> {
    const approval = await this.storage.getApproval(id);
    if (!approval) throw new UserError('This review does not exist any more', 404);
    if (approval.status === 'pending' || approval.respondedAt !== respondedAt) throw new UserError('This review has changed since then', 409, ['host.reviewChanged']);
    await this.storage.revertToPending(id);
    // Another window can have added some since the line above
    if (comments.length) await this.storage.changeComments(id, (since) => [...comments, ...since]);
  }
}

const summarize = (spec: ParsedSpec): SpecSummary => spec;
const countNew = (logs: ImplementationLogEntry[] = []) => logs.flatMap((log) => log.discoveries ?? []).filter(({ decision }) => !decision).length;
const newestFirst = (a: SpecSummary, b: SpecSummary) => (b.lastModified ?? '').localeCompare(a.lastModified ?? '');
