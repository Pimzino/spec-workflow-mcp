import { ProtocolError, ProtocolErrorCode, type GetPromptResult, type Prompt } from '@modelcontextprotocol/server';
import { ToolContext } from '../types.js';
import { PromptDefinition } from './types.js';

// Import individual prompt definitions
import { createSpecPrompt } from './create-spec.js';
import { createSteeringDocPrompt } from './create-steering-doc.js';
import { implementTaskPrompt } from './implement-task.js';
import { specStatusPrompt } from './spec-status.js';
import { injectSpecWorkflowGuidePrompt } from './inject-spec-workflow-guide.js';
import { injectSteeringGuidePrompt } from './inject-steering-guide.js';
import { refreshTasksPrompt } from './refresh-tasks.js';

// Registry of all prompts
const promptDefinitions: PromptDefinition[] = [
  createSpecPrompt,
  createSteeringDocPrompt,
  implementTaskPrompt,
  specStatusPrompt,
  injectSpecWorkflowGuidePrompt,
  injectSteeringGuidePrompt,
  refreshTasksPrompt
];

export function listPrompts(): Prompt[] {
  return promptDefinitions.map(def => def.prompt);
}

export async function handlePromptGet(
  name: string,
  args: Record<string, string>,
  getContext: () => Promise<ToolContext>
): Promise<GetPromptResult> {
  const definition = promptDefinitions.find(def => def.prompt.name === name);
  if (!definition) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown prompt: ${name}`);
  }

  const missing = (definition.prompt.arguments ?? []).filter(arg => arg.required && !args[arg.name]).map(arg => arg.name);
  if (missing.length > 0) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Missing required arguments for prompt ${name}: ${missing.join(', ')}`);
  }

  return { messages: await definition.handler(args, await getContext()) };
}
