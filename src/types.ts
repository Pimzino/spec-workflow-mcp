// Common types for the spec workflow MCP server
import type { CallToolResult } from '@modelcontextprotocol/server';
import type { AuthMode } from './core/auth-mode.js';
import type { Recorder } from './dashboard/approval-storage.js';

// Automation job types
export interface AutomationJob {
  id: string;
  name: string;
  type: 'cleanup-approvals' | 'cleanup-specs' | 'cleanup-archived-specs';
  enabled: boolean;
  config: {
    daysOld: number; // Days without a change. Older approvals and archived specs are deleted, older active specs are archived
  };
  schedule: string; // Cron expression (e.g., "0 2 * * *" for daily at 2 AM)
  lastRun?: string; // ISO timestamp of last execution
  nextRun?: string; // ISO timestamp of next scheduled execution
  createdAt: string; // ISO timestamp
}

export interface SecurityConfig {
  // Rate limiting configuration
  rateLimitEnabled: boolean;
  rateLimitPerMinute: number; // Requests per minute per client
  
  // Audit logging configuration
  auditLogEnabled: boolean;
  auditLogPath?: string; // Path for audit logs
  auditLogRetentionDays: number;
  
  // CORS configuration
  corsEnabled: boolean;
  allowedOrigins: string[]; // List of allowed origins for CORS
}

export interface GlobalSettings {
  auth?: AuthMode; // Who has to sign in. Missing means nobody
  automationJobs: AutomationJob[];
  security?: SecurityConfig; // Optional for backwards compatibility
  createdAt?: string;
  lastModified?: string;
}

export interface JobExecutionHistory {
  jobId: string;
  jobName: string;
  jobType: string;
  executedAt: string;
  success: boolean;
  duration: number; // in milliseconds
  itemsProcessed: number;
  itemsDeleted: number;
  itemsArchived?: number; // Missing in runs before 3.0, which deleted active specs
  error?: string;
}

export interface JobExecutionLog {
  executions: JobExecutionHistory[];
  lastUpdated?: string;
}

export interface ToolContext {
  projectPath: string; // Folder that holds .spec-workflow. The main repository when the server runs in a git worktree
  workspacePath?: string; // Folder the server was started for. Differs from projectPath in a git worktree
  dashboardUrl?: string;
  onlyWorkflowFiles?: boolean; // Reviews can only be about documents in specs and steering
  recordRequest?: Recorder; // The dashboard remembers whose agent asked
}

/** Finds the project of a call. A server that works for all projects needs the path that the agent gave. */
export type GetContext = (projectPath?: string) => Promise<ToolContext>;

export interface SpecData {
  name: string;
  description?: string;
  createdAt: string;
  lastModified: string;
  phases: {
    requirements: PhaseStatus;
    design: PhaseStatus;
    tasks: PhaseStatus;
    implementation: PhaseStatus;
  };
  taskProgress?: {
    total: number;
    completed: number;
    pending: number;
    inProgress?: number;
    blocked?: number;
  };
}

/** Where a document is in the review. It goes back to draft when it changes after a decision. Unreadable: it is there, but cannot be read. */
export type ReviewStatus = 'missing' | 'unreadable' | 'draft' | 'in-review' | 'changes-requested' | 'approved';

export interface PhaseStatus {
  exists: boolean;
  status?: ReviewStatus; // Not set for the implementation phase
  approved?: boolean; // Optional for backwards compatibility  
  lastModified?: string;
}

export interface SteeringStatus {
  exists: boolean;
  documents: {
    product: boolean;
    tech: boolean;
    structure: boolean;
  };
  lastModified?: string;
}

export interface PromptSection {
  key: string;
  value: string;
}

export interface TaskInfo {
  id: string;
  description: string;
  leverage?: string;
  requirements?: string;
  completed: boolean;
  details?: string[];
  prompt?: string;
  promptStructured?: PromptSection[];
}

/** Approved requirements or design that are wrong or cannot be met, or a decision that they do not contain. */
export interface DiscoveryInput {
  summary: string;
  affects: string;            // Requirement, part of the design, or file
  evidence: string;
  proposal: string;
}

/** Only a person decides, in the dashboard. */
export type DiscoveryDecision = 'plan-change' | 'detail' | 'not-right';

export interface Discovery extends DiscoveryInput {
  id: string;                 // Its number inside the log
  decision?: DiscoveryDecision;
  decidedAt?: string;
}

export interface ImplementationLogEntry {
  id: string;
  taskId: string;
  timestamp: string;
  summary: string;
  filesModified: string[];
  filesCreated: string[];
  statistics: {
    linesAdded: number;
    linesRemoved: number;
    filesChanged: number;
  };
  discoveries?: Discovery[];
  artifacts: {
    apiEndpoints?: Array<{
      method: string;           // GET, POST, PUT, DELETE, PATCH
      path: string;             // /api/specs/:name/logs
      purpose: string;          // What this endpoint does
      requestFormat?: string;   // Request body/params format or example
      responseFormat?: string;  // Response format or example
      location: string;         // File path and line number (e.g., "src/server.ts:245")
    }>;
    components?: Array<{
      name: string;             // ComponentName
      type: string;             // "React", "Vue", "Svelte", etc.
      purpose: string;          // What the component does
      location: string;         // File path
      props?: string;           // Props interface or signature
      exports?: string[];       // What it exports
    }>;
    functions?: Array<{
      name: string;             // Function/method name
      purpose: string;          // What it does
      location: string;         // File path and line
      signature?: string;       // Function signature
      isExported: boolean;      // Can it be imported?
    }>;
    classes?: Array<{
      name: string;             // Class name
      purpose: string;          // What it does
      location: string;         // File path
      methods?: string[];       // Public methods
      isExported: boolean;
    }>;
    integrations?: Array<{
      description: string;      // How frontend connects to backend
      frontendComponent: string; // Which component
      backendEndpoint: string;  // Which API endpoint
      dataFlow: string;         // How data flows
    }>;
  };
}

/** An entry before it is saved. */
export type NewImplementationLogEntry = Omit<ImplementationLogEntry, 'id' | 'discoveries'> & { discoveries?: DiscoveryInput[] };

export interface ImplementationLog {
  entries: ImplementationLogEntry[];
  lastUpdated?: string;
}
export interface ToolResponse {
  success: boolean;
  message: string;
  data?: any;
  nextSteps?: string[]; // Optional for backwards compatibility
  projectContext?: {
    projectPath: string;
    workflowRoot: string;
    specName?: string;
    currentPhase?: string;
    dashboardUrl?: string; // Optional for backwards compatibility
  };
}

// Helper function to convert ToolResponse to MCP format
export function toMCPResponse(response: ToolResponse): CallToolResult {
  return {
    content: [{
      type: "text",
      text: JSON.stringify(response)
    }],
    isError: !response.success
  };
}
