import { ProtocolError, ProtocolErrorCode, type GetPromptResult, type Prompt } from '@modelcontextprotocol/server';
import { PROJECT_PATH_DESCRIPTION } from '../tools/project.js';
import { GetContext } from '../types.js';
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

/** The same prompts for a server that works for all projects. */
const sharedPromptDefinitions = promptDefinitions.map(({ prompt, handler }): PromptDefinition => ({
  handler,
  prompt: {
    ...prompt,
    // First, because clients fill in arguments by position and the last ones can be optional
    arguments: [{ name: 'projectPath', description: PROJECT_PATH_DESCRIPTION, required: true }, ...(prompt.arguments ?? [])]
  }
}));

export function listPrompts(shared = false): Prompt[] {
  return (shared ? sharedPromptDefinitions : promptDefinitions).map(def => def.prompt);
}

export async function handlePromptGet(
  name: string,
  args: Record<string, string>,
  getContext: GetContext,
  shared = false
): Promise<GetPromptResult> {
  const definition = (shared ? sharedPromptDefinitions : promptDefinitions).find(def => def.prompt.name === name);
  if (!definition) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown prompt: ${name}`);
  }

  const missing = (definition.prompt.arguments ?? []).filter(arg => arg.required && !args[arg.name]).map(arg => arg.name);
  if (missing.length > 0) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Missing required arguments for prompt ${name}: ${missing.join(', ')}`);
  }

  return { messages: await definition.handler(args, await getContext(args.projectPath)) };
}
