import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Agent } from './generated/Agent';
import type { AgentActivity } from './generated/AgentActivity';
import type { AgentTool } from './generated/AgentTool';
import type { Approval } from './generated/Approval';
import type { ItemsChanged } from './generated/ItemsChanged';
import type { NewAgentToken } from './generated/NewAgentToken';
import type { Space } from './generated/Space';

export type { Agent, AgentActivity, AgentTool, Approval, NewAgentToken };

/** The write tools (14D), in the order Settings shows them. Each is off for an agent until turned on. */
export const AGENT_TOOLS: readonly AgentTool[] = [
  'todo_add',
  'todo_complete',
  'todo_update',
  'note_add',
  'note_append',
  'note_edit',
  'reminder_add',
  'doc_create',
  'doc_append',
  'doc_edit',
  'share_create',
];

/** Settings → AI access (D-094): the switch for the local MCP socket and the agents allowed to read Pewit. */
export interface AgentsApi {
  enabled(): Promise<boolean>;
  /** Where the `pewit-mcp` helper is inside Pewit.app, for the agent's MCP settings. */
  helperPath(): Promise<string>;
  /** Turning it off closes the socket at once; tokens are kept. */
  setEnabled(enabled: boolean): Promise<void>;
  /** Every agent, revoked ones too, the oldest first. Never their tokens. */
  list(): Promise<Agent[]>;
  /**
   * Makes an agent that sees these Spaces, with these write tools already on. The answer holds its token, which is
   * never shown again.
   */
  create(name: string, spaceIds: string[], tools: AgentTool[]): Promise<NewAgentToken>;
  /** Ends an agent's token and makes a new one with the same name, Spaces and tools. The new token is shown once. */
  rotate(id: string): Promise<NewAgentToken>;
  setSpaces(id: string, spaceIds: string[]): Promise<Agent>;
  /** Refuses the agent's token from its next call. */
  revoke(id: string): Promise<Agent>;
  /** Removes a revoked agent from the list (and its activity). */
  forget(id: string): Promise<void>;
  /** Turns these write tools on for the agent and the others off. */
  setTools(id: string, tools: AgentTool[]): Promise<Agent>;
  /** The newest changes agents made, newest first. */
  activity(): Promise<AgentActivity[]>;
  /** Takes one change back. */
  undo(id: string): Promise<AgentActivity>;
  /** Links agents asked for that wait for the person, oldest first (14E). */
  approvals(): Promise<Approval[]>;
  /** Makes the link (needs internet). Refused when the request timed out or the item changed. */
  approve(id: string): Promise<Approval>;
  deny(id: string): Promise<void>;
  /** Called after an agent changed something or a change was undone. Returns the unsubscribe function. */
  onChanged(callback: () => void): Promise<() => void>;
  /** The Spaces an agent can be given (the open ones). */
  spaces(): Promise<Space[]>;
  /** Puts text on the clipboard; false when the clipboard refused. */
  copy(text: string): Promise<boolean>;
}

export const tauriAgentsApi: AgentsApi = {
  enabled: () => invoke<boolean>('agents_enabled'),
  helperPath: () => invoke<string>('agents_helper_path'),
  setEnabled: async (enabled) => {
    await invoke('agents_set_enabled', { enabled });
  },
  list: () => invoke<Agent[]>('agents_list'),
  create: (name, spaceIds, tools) =>
    invoke<NewAgentToken>('agent_create', { name, spaceIds, tools }),
  rotate: (id) => invoke<NewAgentToken>('agent_rotate', { id }),
  setSpaces: (id, spaceIds) => invoke<Agent>('agent_set_spaces', { id, spaceIds }),
  revoke: (id) => invoke<Agent>('agent_revoke', { id }),
  forget: async (id) => {
    await invoke('agent_forget', { id });
  },
  setTools: (id, tools) => invoke<Agent>('agent_set_tools', { id, tools }),
  activity: () => invoke<AgentActivity[]>('agent_activity_list'),
  undo: (id) => invoke<AgentActivity>('agent_activity_undo', { id }),
  approvals: () => invoke<Approval[]>('agent_approvals_list'),
  approve: (id) => invoke<Approval>('agent_approval_approve', { id }),
  deny: async (id) => {
    await invoke('agent_approval_deny', { id });
  },
  onChanged: (callback) =>
    listen<ItemsChanged>('items:changed', (event) => {
      if (event.payload.entity === 'agent') callback();
    }),
  spaces: () => invoke<Space[]>('spaces_list', { includeArchived: false }),
  copy: (text) => invoke<boolean>('copy_text', { value: text }),
};
