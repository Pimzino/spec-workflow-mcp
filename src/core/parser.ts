import { promises as fs } from 'fs';
import { join } from 'path';
import { PathUtils } from './path-utils.js';
import { checkMarkdown, type DocumentFile, readDocumentFile } from './document-file.js';
import { getReviewStatus, readApprovals } from './approval-files.js';
import { hasCode, UserError } from './errors.js';
import { parseTaskProgress } from './task-parser.js';
import { PhaseStatus, SpecData, SteeringStatus } from '../types.js';

export interface ParsedSpec extends SpecData {
  displayName: string;
}

/** `order-tracking_events` becomes `Order tracking events`. */
export function toDisplayName(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim() || name;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Reads the specs and steering documents of one project. Expects a translated path. */
export class SpecParser {
  private readonly bases: string[];

  constructor(private readonly projectPath: string) {
    this.bases = PathUtils.getProjectBases(projectPath);
  }

  getAllSpecs(): Promise<ParsedSpec[]> {
    return this.readSpecs(PathUtils.getSpecPath(this.projectPath, ''), name => this.getSpec(name));
  }

  getAllArchivedSpecs(): Promise<ParsedSpec[]> {
    return this.readSpecs(PathUtils.getArchiveSpecsPath(this.projectPath), name => this.getArchivedSpec(name));
  }

  getSpec(name: string): Promise<ParsedSpec | null> {
    return this.readSpec(name, false);
  }

  getArchivedSpec(name: string): Promise<ParsedSpec | null> {
    return this.readSpec(name, true);
  }

  async getProjectSteeringStatus(): Promise<SteeringStatus> {
    const steeringPath = PathUtils.getSteeringPath(this.projectPath);
    const has = (file: string) => this.resolve(join(steeringPath, file)).then(checkMarkdown).then(() => true, () => false);
    const stats = await this.resolve(steeringPath).then(path => fs.stat(path)).catch(() => null);
    return {
      exists: stats?.isDirectory() ?? false,
      documents: { product: await has('product.md'), tech: await has('tech.md'), structure: await has('structure.md') },
      ...(stats && { lastModified: stats.mtime.toISOString() })
    };
  }

  private async readSpecs(dir: string, read: (name: string) => Promise<ParsedSpec | null>): Promise<ParsedSpec[]> {
    const entries = await this.resolve(dir).then(path => fs.readdir(path, { withFileTypes: true })).catch(() => []);
    const specs: ParsedSpec[] = [];
    for (const entry of entries) {
      const spec = entry.isDirectory() ? await read(entry.name) : null;
      if (spec) specs.push(spec);
    }
    return specs.sort((a, b) => a.name.localeCompare(b.name));
  }

  private async readSpec(name: string, archived: boolean): Promise<ParsedSpec | null> {
    try {
      const specDir = archived ? PathUtils.getArchiveSpecPath(this.projectPath, name) : PathUtils.getSpecPath(this.projectPath, name);
      const approvalsDir = archived ? PathUtils.getArchiveApprovalPath(this.projectPath, name) : PathUtils.getSpecApprovalPath(this.projectPath, name);
      const stats = await fs.stat(await this.resolve(specDir));
      if (!stats.isDirectory()) return null;

      const approvals = await readApprovals(approvalsDir, this.bases);
      const readPhase = async (fileName: string): Promise<{ phase: PhaseStatus; content?: string }> => {
        const document = await this.readDocument(join(specDir, fileName));
        if (!document) return { phase: { exists: false, status: 'missing' } };
        if (document === 'unreadable') return { phase: { exists: true, status: document, approved: false } };
        const status = await getReviewStatus({ fileName, ...document }, name, approvals, approvalsDir, this.bases);
        return {
          phase: { exists: true, status, approved: status === 'approved', lastModified: document.modifiedAt.toISOString() },
          content: document.content
        };
      };

      const requirements = await readPhase('requirements.md');
      const design = await readPhase('design.md');
      const tasks = await readPhase('tasks.md');
      const taskProgress = tasks.content === undefined ? undefined : parseTaskProgress(tasks.content);
      const modified = [requirements, design, tasks].flatMap(({ phase }) => phase.lastModified ?? []);

      return {
        name,
        displayName: toDisplayName(name),
        // Some file systems do not record when a folder was created
        createdAt: (stats.birthtimeMs > 0 ? stats.birthtime : stats.mtime).toISOString(),
        lastModified: [stats.mtime.toISOString(), ...modified].sort().at(-1)!,
        phases: {
          requirements: requirements.phase,
          design: design.phase,
          tasks: tasks.phase,
          implementation: { exists: (taskProgress?.completed ?? 0) > 0 }
        },
        ...(taskProgress && { taskProgress })
      };
    } catch {
      return null;
    }
  }

  /** Null when there is no such file, or one that is never opened. Anything else that is wrong must not look as if it was not written yet. */
  private async readDocument(path: string): Promise<DocumentFile | 'unreadable' | null> {
    try {
      return await readDocumentFile(checkMarkdown(await PathUtils.outsideAsMissing(this.resolve(path))));
    } catch (error) {
      return error instanceof UserError || hasCode(error, 'ENOENT') ? null : 'unreadable';
    }
  }

  /** Every file and folder is looked at through this. It refuses links that lead out of the project. */
  private resolve(path: string): Promise<string> {
    return PathUtils.resolveRealPathWithinBases(path, this.bases);
  }
}
