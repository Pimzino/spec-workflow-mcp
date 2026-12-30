import { promises as fs } from 'fs';
import { basename, dirname, isAbsolute, join, resolve } from 'path';
import { SpecArchiveService } from '../../../src/core/archive-service';
import { readApprovals } from '../../../src/core/approval-files';
import { UserError } from '../../../src/core/errors';
import { type ParsedSpec, SpecParser } from '../../../src/core/parser';
import { PathUtils } from '../../../src/core/path-utils';
import { parseTasksFromMarkdown } from '../../../src/core/task-parser';
import { type ApprovalRequest, ApprovalStorage } from '../../../src/dashboard/approval-storage';
import { ImplementationLogManager } from '../../../src/dashboard/implementation-log-manager';
import { readProjectFile } from '../../../src/dashboard/project-files';
import { changeTaskStatus } from '../../../src/dashboard/tasks';
import { feedbackSummary } from '../../../src/dashboard_frontend/src/lib/feedback';
import { sentenceCase } from '../../../src/dashboard_frontend/src/lib/text';
import {
  DOCUMENTS,
  type Decision,
  type DocumentName,
  type ParsedTask,
  type ProjectState,
  type Review,
  type SelectedSpec,
  type SpecRef,
  type SpecSummary,
  STEERING_DOCUMENTS,
  type SteeringDocument,
  type SteeringName,
  type TaskStatus,
} from '../shared/protocol';
import { type ReviewComment, readComments } from './comments';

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
    const current = selected && list.some((spec) => spec.name === selected.name) ? selected : null;
    return {
      folder: { path: this.folder, custom: this.custom, found },
      specs: specs.map(summarize).sort(newestFirst),
      archived: archived.map(summarize).sort(newestFirst),
      reviews,
      steering,
      selected: current && (await this.getDetails(current)),
    };
  }

  private async getDetails(ref: SpecRef): Promise<SelectedSpec> {
    const [tasks, logs] = await Promise.all([
      this.getTasks(ref),
      new ImplementationLogManager(this.specPath(ref)).getAllLogs().catch(() => []),
    ]);
    return { ...ref, tasks, logs };
  }

  async getTasks(ref: SpecRef): Promise<ParsedTask[]> {
    const file = await readProjectFile(this.folders, join(this.specPath(ref), 'tasks.md')).catch(() => null);
    return file ? parseTasksFromMarkdown(file.content).tasks : [];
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

  /** The path to open. Fails when the file is missing or is a link that leads out of the project. */
  private async openable(path: string): Promise<string> {
    await PathUtils.resolveRealPathWithinBases(path, this.bases);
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
    if (!approval) throw new UserError('This review does not exist any more');
    if (approval.status !== 'pending') throw new UserError('This review already has a decision');
    return approval;
  }

  async getReview(id: string): Promise<{ id: string; title: string; path: string; content: string; comments: ReviewComment[] }> {
    const approval = await this.getPending(id);
    const file = await this.storage.readApprovalFile(approval.filePath);
    if (!file) throw new UserError(`File not found in project: ${approval.filePath}`);
    return { id, title: approval.title, path: file.filePath, content: file.content, comments: readComments(approval.comments) };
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
   * `expected` is the text the person decides about. For any other text the decision is refused.
   */
  async decide(id: string, decision: Decision, expected: string, note = ''): Promise<Decided> {
    const { title, content, comments } = await this.getReview(id);
    if (content !== expected) throw new DocumentChanged(title);
    if (decision === 'approve') await this.storage.updateApproval(id, 'approved', 'Approved in VS Code', undefined, []);
    else if (decision === 'reject') await this.storage.updateApproval(id, 'rejected', note);
    else {
      const timestamp = new Date().toISOString();
      const all: ReviewComment[] = note ? [{ id: `comment_${Date.now()}`, type: 'general', comment: note, timestamp }, ...comments] : comments;
      if (all.length === 0) throw new UserError('Write what should change first');
      const summary = feedbackSummary(all);
      await this.storage.updateApproval(id, 'needs-revision', summary, JSON.stringify({ decision, comments: all, summary, timestamp }, null, 2), all);
    }
    return { id, title, comments, respondedAt: (await this.storage.getApproval(id))?.respondedAt };
  }

  /** Only takes back the decision it belongs to, not one that somebody made later. */
  async undo({ id, respondedAt, comments }: Decided): Promise<void> {
    const approval = await this.storage.getApproval(id);
    if (!approval) throw new UserError('This review does not exist any more');
    if (approval.status === 'pending' || approval.respondedAt !== respondedAt) throw new UserError('This review has changed since then');
    await this.storage.revertToPending(id);
    if (comments.length) await this.storage.changeComments(id, () => comments);
  }
}

const summarize = (spec: ParsedSpec): SpecSummary => ({ ...spec, displayName: sentenceCase(spec.name) });
const newestFirst = (a: SpecSummary, b: SpecSummary) => (b.lastModified ?? '').localeCompare(a.lastModified ?? '');
