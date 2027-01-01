import {
  fromJsonSchema,
  ProtocolError,
  ProtocolErrorCode,
  type CallToolResult,
  type JsonSchemaType,
  type Tool
} from '@modelcontextprotocol/server';
import { specWorkflowGuideTool, specWorkflowGuideHandler } from './spec-workflow-guide.js';
import { specStatusTool, specStatusHandler } from './spec-status.js';
import { steeringGuideTool, steeringGuideHandler } from './steering-guide.js';
import { approvalsTool, approvalsHandler } from './approvals.js';
import { logImplementationTool, logImplementationHandler } from './log-implementation.js';
import { PROJECT_PATH_DESCRIPTION } from './project.js';
import { GetContext, ToolContext, ToolResponse, toMCPResponse } from '../types.js';

type ToolHandler = (args: any, context: ToolContext) => Promise<ToolResponse>;

const definitions: Array<[Tool, ToolHandler]> = [
  [specWorkflowGuideTool, specWorkflowGuideHandler],
  [steeringGuideTool, steeringGuideHandler],
  [specStatusTool, specStatusHandler],
  [approvalsTool, approvalsHandler],
  [logImplementationTool, logImplementationHandler]
];

const withSchema = (definition: Tool, handler: ToolHandler) => ({
  definition,
  handler,
  schema: fromJsonSchema(definition.inputSchema as JsonSchemaType)
});

const tools = definitions.map(([definition, handler]) => withSchema(definition, handler));

/** The same tools for a server that works for all projects. The context is already about the project of the call. */
const sharedTools = definitions.map(([definition, handler]) => withSchema({
  ...definition,
  inputSchema: {
    ...definition.inputSchema,
    properties: { ...definition.inputSchema.properties, projectPath: { type: 'string', description: PROJECT_PATH_DESCRIPTION } },
    required: ['projectPath', ...(definition.inputSchema.required ?? [])]
  }
}, (args, context) => handler({ ...args, projectPath: undefined }, context)));

export function listTools(shared = false): Tool[] {
  return (shared ? sharedTools : tools).map(tool => tool.definition);
}

/** Some clients send null for an optional argument that is not given. */
function dropUnsetArguments(args: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([name, value]) => value !== null || required.includes(name)));
}

/**
 * An unknown tool is a protocol error. Everything else, including invalid arguments,
 * is a tool result with isError, because only those reach the model so it can correct the call.
 */
export async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  getContext: GetContext,
  shared = false
): Promise<CallToolResult> {
  const tool = (shared ? sharedTools : tools).find(({ definition }) => definition.name === name);
  if (!tool) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${name}`);
  }

  try {
    const given = dropUnsetArguments(args, tool.definition.inputSchema.required);
    const { issues } = await tool.schema['~standard'].validate(given);
    if (issues) {
      const details = issues.map(issue => issue.message.replace(/(^|, )data\b/g, '$1arguments')).join(', ');
      return toMCPResponse({ success: false, message: `Invalid arguments for ${name}: ${details}` });
    }
    return toMCPResponse(await tool.handler(given, await getContext(given.projectPath as string | undefined)));
  } catch (error) {
    return toMCPResponse({ success: false, message: error instanceof Error ? error.message : String(error) });
  }
}
