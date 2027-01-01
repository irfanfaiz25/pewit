import { AGENT_TOOLS, type AgentTool } from '@/lib/ipc/agents';

/** How much an agent may do (D-101). "Custom" is any other mix of the tools. */
export const ACCESS_LEVELS = ['read', 'add', 'custom'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/**
 * The tools by what they are about (D-211). Reading todos, notes, docs and the list of links comes with the Spaces of an
 * agent and has no switch; the page says so in words. Reminders and findings have one.
 */
export const TOOL_GROUPS = [
  {
    id: 'todos',
    tools: ['todo_add', 'todo_complete', 'todo_reopen', 'todo_update', 'todo_steps', 'todo_move'],
  },
  { id: 'notes', tools: ['note_add', 'note_append', 'note_edit'] },
  { id: 'docs', tools: ['doc_create', 'doc_append', 'doc_edit'] },
  {
    id: 'reminders',
    tools: ['reminders_list', 'reminder_add', 'reminder_update', 'reminder_complete'],
  },
  { id: 'findings', tools: ['findings_list', 'finding_ready', 'finding_reply'] },
  { id: 'links', tools: ['share_create'] },
] as const satisfies readonly { id: string; tools: readonly AgentTool[] }[];

/** The tools whose switch needs a sentence beside it, before it is turned on. */
export const TOOLS_WITH_NOTE: readonly AgentTool[] = ['finding_reply'];

/** What "Read and add" turns on: new things only, never a change to what exists or a link. */
export const ADD_TOOLS: readonly AgentTool[] = [
  'todo_add',
  'note_add',
  'reminder_add',
  'doc_create',
];

/** The tools of a level; `custom` is the ones the person ticked. Always in the order Settings shows them. */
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
