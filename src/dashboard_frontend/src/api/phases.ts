import type { PhaseStep } from '../ui/PhaseTrack';
import type { Status } from '../ui/StatusBadge';
import type { Approval, DocName, SpecSummary } from './types';

export const DOCS: DocName[] = ['requirements', 'design', 'tasks'];

/** The document an approval is about, or null when it is not a spec document. */
export function approvalDoc(approval: Approval): { spec: string; doc: DocName } | null {
  const match = approval.filePath?.match(/specs[\\/]([^\\/]+)[\\/](requirements|design|tasks)\.md$/);
  return match?.[1] && match[2] ? { spec: match[1], doc: match[2] as DocName } : null;
}

function docStatus(spec: SpecSummary, doc: DocName, approvals: Approval[]): Status {
  const phase = spec.phases?.[doc];
  if (phase?.status) return phase.status;
  if (!phase?.exists) return 'missing';
  const waiting = approvals.some((a) => {
    const target = approvalDoc(a);
    return a.status === 'pending' && target?.spec === spec.name && target.doc === doc;
  });
  // Without a status from the server we only know the file is there. Do not claim it was approved.
  return waiting ? 'in-review' : 'written';
}

/** The one at the top has kept its agent waiting the longest. */
export function waitingReviews(approvals: Approval[]): Approval[] {
  return approvals
    .filter((a) => a.status === 'pending')
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}

/** One word for a whole spec. What stops it comes before what moves it. */
export function specStatus(spec: SpecSummary, approvals: Approval[]): Status {
  const documents = DOCS.map((doc) => docStatus(spec, doc, approvals));
  const { total = 0, completed = 0, blocked = 0 } = spec.taskProgress ?? {};
  if (documents.includes('unreadable')) return 'unreadable';
  if (documents.includes('in-review')) return 'in-review';
  if (documents.includes('changes-requested')) return 'changes-requested';
  if (blocked) return 'blocked';
  if (total && completed >= total) return 'completed';
  return completed ? 'in-progress' : 'draft';
}

/** The document the work is at: the first one that is not approved, or the last one that exists. */
export function currentDocument(spec: SpecSummary, approvals: Approval[]): DocName | null {
  const existing = DOCS.filter((doc) => spec.phases?.[doc]?.exists);
  return existing.find((doc) => docStatus(spec, doc, approvals) !== 'approved') ?? existing.at(-1) ?? null;
}

export function specSteps(spec: SpecSummary, approvals: Approval[]): PhaseStep[] {
  const progress = spec.taskProgress;
  const build: Status =
    !progress?.total || progress.completed === 0
      ? 'missing'
      : progress.completed >= progress.total
        ? 'completed'
        : 'in-progress';
  return [
    ...DOCS.map((id) => ({ id, status: docStatus(spec, id, approvals) })),
    { id: 'build' as const, status: build, progress: progress?.total ? progress : undefined },
  ];
}
