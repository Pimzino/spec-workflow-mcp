import type { SpecSummary } from '../../../src/dashboard_frontend/src/api/types';
import type { ParsedTask } from '../../../src/core/task-parser';
import type { Discovery, DiscoveryDecision, DiscoveryInput, ImplementationLogEntry } from '../../../src/types';
import { DECISIONS as DISCOVERY_DECISIONS } from '../../../src/dashboard/discoveries';

export { DISCOVERY_DECISIONS };
export type { SpecSummary, ParsedTask, Discovery, DiscoveryDecision, DiscoveryInput, ImplementationLogEntry };

export const DOCUMENTS = ['requirements', 'design', 'tasks'] as const;
export const STEERING_DOCUMENTS = ['product', 'tech', 'structure'] as const;
export const TASK_STATUSES = ['pending', 'in-progress', 'completed', 'blocked'] as const;
export const DECISIONS = ['approve', 'needs-revision', 'reject'] as const;
export const TABS = ['overview', 'reviews', 'specs', 'tasks', 'logs', 'steering'] as const;
export const SOUNDS = ['approval-pending', 'task-completed'] as const;
/** As many as the dashboard accepts at once. */
export const MAX_DECISIONS = 100;

export type DocumentName = (typeof DOCUMENTS)[number];
export type SteeringName = (typeof STEERING_DOCUMENTS)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type Decision = (typeof DECISIONS)[number];
export type Tab = (typeof TABS)[number];
export type Sound = (typeof SOUNDS)[number];

/** A document that waits for a decision. */
export interface Review {
  id: string;
  title: string;
  createdAt: string;
  /** What the document is, or null when it is no spec or steering document. */
  kind: DocumentName | 'steering' | null;
  /** Folder name of the spec, or `steering`. */
  group: string;
  comments: number;
}

export interface SteeringDocument {
  name: SteeringName;
  status: 'missing' | 'unreadable' | 'written' | 'in-review';
  lastModified?: string;
}

export interface SpecRef {
  name: string;
  archived: boolean;
}

export interface ActiveSpec extends SpecSummary {
  /** Discoveries in its logs that nobody has decided on. */
  newDiscoveries: number;
}

export interface SelectedSpec extends SpecRef {
  tasks: ParsedTask[];
  logs: ImplementationLogEntry[];
}

export interface ProjectState {
  /** Folder that holds .spec-workflow. Null without an open folder. */
  folder: { path: string; custom: boolean; isOpen: boolean; found: boolean } | null;
  specs: ActiveSpec[];
  archived: SpecSummary[];
  /** The one that waits the longest comes first. */
  reviews: Review[];
  steering: SteeringDocument[];
  selected: SelectedSpec | null;
}

export type Texts = Record<string, unknown>;

export type ToWebview =
  | { type: 'language'; language: string; texts: Texts; shared: Texts; english: Texts; sharedEnglish: Texts }
  | { type: 'state'; state: ProjectState }
  | { type: 'show'; tab: Tab }
  | { type: 'play'; sound: Sound; volume: number };

export type FromWebview =
  | { type: 'ready' }
  | { type: 'select'; spec: string; archived: boolean }
  | { type: 'open-document'; spec: string; archived: boolean; document: DocumentName }
  | { type: 'open-steering'; document: SteeringName }
  | { type: 'open-review'; id: string }
  | { type: 'decide'; ids: string[]; decision: Decision }
  | { type: 'set-task-status'; spec: string; task: string; status: TaskStatus }
  | { type: 'decide-discovery'; spec: string; log: string; discovery: string; decision: DiscoveryDecision; seen: DiscoveryInput }
  | { type: 'copy-task-prompt'; spec: string; archived: boolean; task: string }
  | { type: 'copy-steering-prompt' }
  | { type: 'archive'; spec: string }
  | { type: 'restore'; spec: string }
  | { type: 'choose-folder' }
  | { type: 'open-setup' }
  | { type: 'reset-folder' };

type Check = (value: unknown) => boolean;
const text: Check = (value) => typeof value === 'string' && value.length > 0 && value.length <= 500;
const flag: Check = (value) => typeof value === 'boolean';
const oneOf =
  (values: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && values.includes(value);
/** The text of a discovery, as long as it is. It is only compared. */
const seen: Check = (value) => {
  const texts = Object.entries(value ?? {});
  return texts.length === 4 && texts.every(([key, part]) => ['summary', 'affects', 'evidence', 'proposal'].includes(key) && typeof part === 'string');
};
const ids: Check = (value) => Array.isArray(value) && value.length > 0 && value.length <= MAX_DECISIONS && value.every(text);

const FIELDS: { [T in FromWebview['type']]: Record<Exclude<keyof Extract<FromWebview, { type: T }>, 'type'>, Check> } = {
  ready: {},
  select: { spec: text, archived: flag },
  'open-document': { spec: text, archived: flag, document: oneOf(DOCUMENTS) },
  'open-steering': { document: oneOf(STEERING_DOCUMENTS) },
  'open-review': { id: text },
  decide: { ids, decision: oneOf(DECISIONS) },
  'set-task-status': { spec: text, task: text, status: oneOf(TASK_STATUSES) },
  'decide-discovery': { spec: text, log: text, discovery: text, decision: oneOf(DISCOVERY_DECISIONS), seen },
  'copy-task-prompt': { spec: text, archived: flag, task: text },
  'copy-steering-prompt': {},
  archive: { spec: text },
  restore: { spec: text },
  'choose-folder': {},
  'open-setup': {},
  'reset-folder': {},
};

/** The page shows text from the repository, so nothing it sends is trusted. Returns null for anything unexpected. */
export function parseMessage(value: unknown): FromWebview | null {
  if (typeof value !== 'object' || value === null) return null;
  const message = value as Record<string, unknown>;
  if (typeof message.type !== 'string' || !Object.hasOwn(FIELDS, message.type)) return null;
  const fields: Record<string, Check> = FIELDS[message.type as FromWebview['type']];
  if (Object.keys(message).some((key) => key !== 'type' && !Object.hasOwn(fields, key))) return null;
  return Object.entries(fields).every(([key, check]) => check(message[key])) ? (message as FromWebview) : null;
}
