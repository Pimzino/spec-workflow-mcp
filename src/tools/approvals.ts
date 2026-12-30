import type { Tool } from '@modelcontextprotocol/server';
import { ToolContext, ToolResponse } from '../types.js';
import { ApprovalStorage } from '../dashboard/approval-storage.js';
import { validateProjectPath, PathUtils } from '../core/path-utils.js';
import { readFile } from 'fs/promises';
import { resolveProject, START_DASHBOARD, toProjectRelativePath } from './project.js';
import { validateTasksMarkdown, formatValidationErrors } from '../core/task-validator.js';

/**
 * These calls are short, so the storage is never started: start() watches the
 * approvals folder for the dashboard and creates it when it is missing.
 */
async function openApprovals(context: ToolContext, requestedPath?: string) {
  const project = resolveProject(context, requestedPath);
  const path = await validateProjectPath(project.path);
  return { project, path, storage: new ApprovalStorage(path) };
}

export const approvalsTool: Tool = {
  name: 'approvals',
  description: `Manage approval requests through the dashboard interface.

# Instructions
Use this tool to request, check status, or delete approval requests. The action parameter determines the operation:
- 'request': Create a new approval request after creating each document
- 'status': Check the current status of an approval request
- 'delete': Clean up completed, rejected, or needs-revision approval requests (cannot delete pending requests)

CRITICAL: Only provide filePath parameter for requests - the dashboard reads files directly. Never include document content. Wait for user to review and approve before continuing.`,
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['request', 'status', 'delete'],
        description: 'The action to perform: request, status, or delete'
      },
      projectPath: {
        type: 'string',
        description: 'Absolute path to the project root (optional - uses server context path if not provided)'
      },
      approvalId: {
        type: 'string',
        description: 'The ID of the approval request (required for status and delete actions)'
      },
      title: {
        type: 'string',
        description: 'Brief title describing what needs approval (required for request action)'
      },
      filePath: {
        type: 'string',
        description: 'Path to the file that needs approval, relative to the project root or absolute inside it (required for request action)'
      },
      type: {
        type: 'string',
        enum: ['document', 'action'],
        description: 'Type of approval request - "document" for content approval, "action" for action approval (required for request)'
      },
      category: {
        type: 'string',
        enum: ['spec', 'steering'],
        description: 'Category of the approval request - "spec" for specifications, "steering" for steering documents (required for request)'
      },
      categoryName: {
        type: 'string',
        description: 'Name of the spec or "steering" for steering documents (required for request)'
      }
    },
    required: ['action']
  },
  annotations: {
    title: 'Approvals',
    destructiveHint: true,
  }
};

// Type definitions for discriminated unions
type RequestApprovalArgs = {
  action: 'request';
  projectPath?: string;
  title: string;
  filePath: string;
  type: 'document' | 'action';
  category: 'spec' | 'steering';
  categoryName: string;
};

type StatusApprovalArgs = {
  action: 'status';
  projectPath?: string;
  approvalId: string;
};

type DeleteApprovalArgs = {
  action: 'delete';
  projectPath?: string;
  approvalId: string;
};

type ApprovalArgs = RequestApprovalArgs | StatusApprovalArgs | DeleteApprovalArgs;

// Type guard functions
function isRequestApproval(args: ApprovalArgs): args is RequestApprovalArgs {
  return args.action === 'request';
}

function isStatusApproval(args: ApprovalArgs): args is StatusApprovalArgs {
  return args.action === 'status';
}

function isDeleteApproval(args: ApprovalArgs): args is DeleteApprovalArgs {
  return args.action === 'delete';
}

export async function approvalsHandler(
  args: {
    action: 'request' | 'status' | 'delete';
    projectPath?: string;
    approvalId?: string;
    title?: string;
    filePath?: string;
    type?: 'document' | 'action';
    category?: 'spec' | 'steering';
    categoryName?: string;
  },
  context: ToolContext
): Promise<ToolResponse> {
  // Cast to discriminated union type
  const typedArgs = args as ApprovalArgs;

  switch (typedArgs.action) {
    case 'request':
      if (isRequestApproval(typedArgs)) {
        // Validate required fields for request
        if (!args.title || !args.filePath || !args.type || !args.category || !args.categoryName) {
          return {
            success: false,
            message: 'Missing required fields for request action. Required: title, filePath, type, category, categoryName'
          };
        }
        return handleRequestApproval(typedArgs, context);
      }
      break;
    case 'status':
      if (isStatusApproval(typedArgs)) {
        // Validate required fields for status
        if (!args.approvalId) {
          return {
            success: false,
            message: 'Missing required field for status action. Required: approvalId'
          };
        }
        return handleGetApprovalStatus(typedArgs, context);
      }
      break;
    case 'delete':
      if (isDeleteApproval(typedArgs)) {
        // Validate required fields for delete
        if (!args.approvalId) {
          return {
            success: false,
            message: 'Missing required field for delete action. Required: approvalId'
          };
        }
        return handleDeleteApproval(typedArgs, context);
      }
      break;
    default:
      return {
        success: false,
        message: `Unknown action: ${(args as any).action}. Use 'request', 'status', or 'delete'.`
      };
  }

  // This should never be reached due to exhaustive type checking
  return {
    success: false,
    message: 'Invalid action configuration'
  };
}

async function handleRequestApproval(
  args: RequestApprovalArgs,
  context: ToolContext
): Promise<ToolResponse> {
  try {
    const { project, path, storage } = await openApprovals(context, args.projectPath);

    const filePath = toProjectRelativePath(path, args.filePath);
    if (filePath.includes('..')) {
      return {
        success: false,
        message: 'Security error: path traversal (..) is not allowed in filePath. Use a path inside the project folder.'
      };
    }
    PathUtils.validateSimplePathSegment(args.categoryName, 'categoryName');

    const readDocument = async () =>
      readFile(
        await PathUtils.resolveRealPathWithinBases(PathUtils.safeJoin(path, filePath), PathUtils.getProjectBases(path)),
        'utf-8'
      );

    const isMarkdownFile = filePath.toLowerCase().endsWith('.md');
    let markdownContent: string | undefined;

    if (isMarkdownFile) {
      try {
        markdownContent = await readDocument();
      } catch (fileError) {
        const errorMessage = fileError instanceof Error ? fileError.message : String(fileError);
        return {
          success: false,
          message: `Failed to read markdown file for validation: ${errorMessage}`
        };
      }

      // Loaded on first use, because the MDX compiler slows down every server start
      const { validateMarkdownForMdx, formatMdxValidationIssues } = await import('../core/mdx-validator.js');
      const mdxValidation = await validateMarkdownForMdx(markdownContent);
      if (!mdxValidation.valid) {
        const formattedIssues = formatMdxValidationIssues(mdxValidation.issues);

        return {
          success: false,
          message: 'Markdown file has MDX compatibility errors that must be fixed before approval',
          data: {
            errorCount: mdxValidation.issues.length,
            summary: {
              totalIssues: mdxValidation.issues.length,
              rules: [...new Set(mdxValidation.issues.map(issue => issue.ruleId))]
            }
          },
          nextSteps: [
            'Fix MDX compatibility issues listed below',
            'For literal comparisons (for example "<5%"), use "&lt;5%" or inline code (`<5%`)',
            'Re-request approval after fixing',
            ...formattedIssues
          ]
        };
      }
    }

    // Validate tasks.md format before allowing approval request
    if (filePath.endsWith('tasks.md')) {
      const content = markdownContent ?? await readDocument();
      const validationResult = validateTasksMarkdown(content);

      if (!validationResult.valid) {

        const errorMessages = formatValidationErrors(validationResult);

        return {
          success: false,
          message: 'Tasks document has format errors that must be fixed before approval',
          data: {
            errorCount: validationResult.errors.length,
            warningCount: validationResult.warnings.length,
            summary: validationResult.summary
          },
          nextSteps: [
            'Fix the format errors listed below',
            'Ensure each task has: checkbox (- [ ]), numeric ID (1.1), description',
            'Ensure metadata uses underscores: _Requirements: ..._',
            'Ensure _Prompt ends with underscore',
            'Re-request approval after fixing',
            ...errorMessages
          ]
        };
      }
    }

    const approvalId = await storage.createApproval(
      args.title,
      filePath,
      args.category,
      args.categoryName,
      args.type
    );


    // Build deeplink URL that navigates directly to this specific approval
    const deeplink = context.dashboardUrl
      ? `${context.dashboardUrl}/approvals?id=${encodeURIComponent(approvalId)}`
      : undefined;

    return {
      success: true,
      message: `Approval request created successfully. Please review in dashboard: ${deeplink || `Start with: ${START_DASHBOARD}`}`,
      data: {
        approvalId,
        title: args.title,
        filePath,
        type: args.type,
        status: 'pending',
        dashboardUrl: deeplink
      },
      nextSteps: [
        'BLOCKING - Dashboard approval required',
        'VERBAL APPROVAL NOT ACCEPTED',
        'Do not proceed on verbal confirmation',
        deeplink ? `Use dashboard: ${deeplink}` : `Ask the user to start the dashboard with: ${START_DASHBOARD}`,
        `Poll status with: approvals action:"status" approvalId:"${approvalId}"`
      ],
      projectContext: {
        projectPath: project.agentPath,
        workflowRoot: project.agentWorkflowRoot,
        dashboardUrl: deeplink
      }
    };

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: `Failed to create approval request: ${errorMessage}`
    };
  }
}

async function handleGetApprovalStatus(
  args: StatusApprovalArgs,
  context: ToolContext
): Promise<ToolResponse> {
  // approvalId is guaranteed by type

  try {
    const { project, storage } = await openApprovals(context, args.projectPath);

    const approval = await storage.getApproval(args.approvalId);

    if (!approval) {
      return {
        success: false,
        message: `Approval request not found: ${args.approvalId}`
      };
    }


    const isCompleted = approval.status === 'approved' || approval.status === 'rejected';
    const canProceed = approval.status === 'approved';
    const mustWait = approval.status !== 'approved';
    const nextSteps: string[] = [];

    if (approval.status === 'pending') {
      nextSteps.push('BLOCKED - Do not proceed');
      nextSteps.push('VERBAL APPROVAL NOT ACCEPTED - Use dashboard or VS Code extension only');
      nextSteps.push('Approval must be done via dashboard or VS Code extension');
      nextSteps.push('Continue polling with approvals action:"status"');
    } else if (approval.status === 'approved') {
      nextSteps.push('APPROVED - Can proceed');
      nextSteps.push('Run approvals action:"delete" before continuing');
      if (approval.response) {
        nextSteps.push(`Response: ${approval.response}`);
      }
    } else if (approval.status === 'rejected') {
      nextSteps.push('BLOCKED - REJECTED');
      nextSteps.push('Do not proceed');
      nextSteps.push('Review feedback and revise');
      if (approval.response) {
        nextSteps.push(`Reason: ${approval.response}`);
      }
      if (approval.annotations) {
        nextSteps.push(`Notes: ${approval.annotations}`);
      }
    } else if (approval.status === 'needs-revision') {
      nextSteps.push('BLOCKED - Do not proceed');
      nextSteps.push('Update document with feedback');
      nextSteps.push('Create NEW approval request');
      if (approval.response) {
        nextSteps.push(`Feedback: ${approval.response}`);
      }
      if (approval.annotations) {
        nextSteps.push(`Notes: ${approval.annotations}`);
      }
      if (approval.comments && approval.comments.length > 0) {
        nextSteps.push(`${approval.comments.length} comments for targeted fixes:`);
        // Add each comment to nextSteps for visibility
        approval.comments.forEach((comment, index) => {
          if (comment.type === 'selection' && comment.selectedText) {
            nextSteps.push(`  Comment ${index + 1} on "${comment.selectedText.substring(0, 50)}...": ${comment.comment}`);
          } else {
            nextSteps.push(`  Comment ${index + 1} (general): ${comment.comment}`);
          }
        });
      }
    }

    return {
      success: true,
      message: approval.status === 'pending'
        ? `BLOCKED: Status is ${approval.status}. Verbal approval is NOT accepted. Use dashboard or VS Code extension only.`
        : `Approval status: ${approval.status}`,
      data: {
        approvalId: args.approvalId,
        title: approval.title,
        type: approval.type,
        status: approval.status,
        createdAt: approval.createdAt,
        respondedAt: approval.respondedAt,
        response: approval.response,
        annotations: approval.annotations,
        comments: approval.comments,
        isCompleted,
        canProceed,
        mustWait,
        blockNext: !canProceed,
        dashboardUrl: context.dashboardUrl
      },
      nextSteps,
      projectContext: {
        projectPath: project.agentPath,
        workflowRoot: project.agentWorkflowRoot,
        dashboardUrl: context.dashboardUrl
      }
    };

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: `Failed to check approval status: ${errorMessage}`
    };
  }
}

async function handleDeleteApproval(
  args: DeleteApprovalArgs,
  context: ToolContext
): Promise<ToolResponse> {
  // approvalId is guaranteed by type

  try {
    const { project, storage } = await openApprovals(context, args.projectPath);

    // Check if approval exists and its status
    const approval = await storage.getApproval(args.approvalId);
    if (!approval) {
      return {
        success: false,
        message: `Approval request "${args.approvalId}" not found`,
        nextSteps: [
          'Verify the approval ID',
          'It may already be deleted'
        ]
      };
    }

    // Only block deletion of pending requests (still awaiting approval)
    // Allow deletion of: approved, needs-revision, rejected
    if (approval.status === 'pending') {
      return {
        success: false,
        message: `BLOCKED: Cannot delete - status is "${approval.status}". This approval is still awaiting review. VERBAL APPROVAL NOT ACCEPTED. Use dashboard or VS Code extension.`,
        data: {
          approvalId: args.approvalId,
          currentStatus: approval.status,
          title: approval.title,
          blockProgress: true,
          canProceed: false
        },
        nextSteps: [
          'STOP - Cannot delete pending approval',
          'Wait for approval or rejection',
          'Poll with approvals action:"status"',
          'Delete only after status changes to approved, rejected, or needs-revision'
        ]
      };
    }

    // Delete the approval
    const deleted = await storage.deleteApproval(args.approvalId);

    if (deleted) {
      return {
        success: true,
        message: `Approval request "${args.approvalId}" deleted successfully`,
        data: {
          deletedApprovalId: args.approvalId,
          title: approval.title,
          category: approval.category,
          categoryName: approval.categoryName
        },
        nextSteps: [
          'Cleanup complete',
          'Continue to next phase'
        ],
        projectContext: {
          projectPath: project.agentPath,
          workflowRoot: project.agentWorkflowRoot,
          dashboardUrl: context.dashboardUrl
        }
      };
    } else {
      return {
        success: false,
        message: `Failed to delete approval request "${args.approvalId}"`,
        nextSteps: [
          'Check file permissions',
          'Verify approval exists',
          'Retry'
        ]
      };
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: `Failed to delete approval: ${errorMessage}`,
      nextSteps: [
        'Check project path',
        'Verify permissions',
        'Check approval system'
      ]
    };
  }
}
