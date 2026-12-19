import { AGENT_TOOLS, type AgentTool } from '@/lib/ipc/agents';

/** How much an agent may do (D-101). "Custom" is any other mix of the write tools. */
export const ACCESS_LEVELS = ['read', 'add', 'custom'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/** What "Read and add" turns on: new things only, never a change to what exists or a link. */
export const ADD_TOOLS: readonly AgentTool[] = [
  'todo_add',
  'note_add',
  'reminder_add',
  'doc_create',
];

/** The write tools of a level; `custom` is the ones the person ticked. Always in the order Settings shows them. */
export function toolsOf(level: AccessLevel, custom: ReadonlySet<AgentTool>): AgentTool[] {
  if (level === 'read') return [];
  if (level === 'add') return [...ADD_TOOLS];
  return AGENT_TOOLS.filter((tool) => custom.has(tool));
}

/** The level that matches the tools an agent has: none is Read only, exactly the add tools is Read and add. */
export function levelOf(tools: readonly AgentTool[]): AccessLevel {
  if (tools.length === 0) return 'read';
  const have = new Set(tools);
  if (have.size === ADD_TOOLS.length && ADD_TOOLS.every((tool) => have.has(tool))) return 'add';
  return 'custom';
}

/** The "add" tools an agent does not have yet, in order: what the agent cannot do that it probably will try. */
export function missingAddTools(tools: readonly AgentTool[]): AgentTool[] {
  const have = new Set(tools);
  return ADD_TOOLS.filter((tool) => !have.has(tool));
}
