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
import { ToolContext, ToolResponse, toMCPResponse } from '../types.js';

type ToolHandler = (args: any, context: ToolContext) => Promise<ToolResponse>;

const tools = ([
  [specWorkflowGuideTool, specWorkflowGuideHandler],
  [steeringGuideTool, steeringGuideHandler],
  [specStatusTool, specStatusHandler],
  [approvalsTool, approvalsHandler],
  [logImplementationTool, logImplementationHandler]
] as Array<[Tool, ToolHandler]>).map(([definition, handler]) => ({
  definition,
  handler,
  schema: fromJsonSchema(definition.inputSchema as JsonSchemaType)
}));

export function listTools(): Tool[] {
  return tools.map(tool => tool.definition);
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
  getContext: () => Promise<ToolContext>
): Promise<CallToolResult> {
  const tool = tools.find(({ definition }) => definition.name === name);
  if (!tool) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${name}`);
  }

  try {
    const context = await getContext();
    const given = dropUnsetArguments(args, tool.definition.inputSchema.required);
    const { issues } = await tool.schema['~standard'].validate(given);
    if (issues) {
      const details = issues.map(issue => issue.message.replace(/(^|, )data\b/g, '$1arguments')).join(', ');
      return toMCPResponse({ success: false, message: `Invalid arguments for ${name}: ${details}` });
    }
    return toMCPResponse(await tool.handler(given, context));
  } catch (error) {
    return toMCPResponse({ success: false, message: error instanceof Error ? error.message : String(error) });
  }
}
