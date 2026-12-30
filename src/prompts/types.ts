import type { Prompt, PromptMessage } from '@modelcontextprotocol/server';
import { ToolContext } from '../types.js';

export interface PromptDefinition {
  prompt: Prompt;
  handler: (args: Record<string, string>, context: ToolContext) => Promise<PromptMessage[]>;
}
