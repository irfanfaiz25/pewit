import { invoke } from '@tauri-apps/api/core';
import type { Agent } from './generated/Agent';
import type { NewAgentToken } from './generated/NewAgentToken';
import type { Space } from './generated/Space';

export type { Agent, NewAgentToken };

/** The MCP settings an agent needs to start Pewit's helper (the usual `mcpServers` shape). */
export function mcpConfig(helperPath: string, token: string): string {
  return JSON.stringify(
    { mcpServers: { pewit: { command: helperPath, env: { PEWIT_TOKEN: token } } } },
    null,
    2,
  );
}

/** Settings → AI access (D-094): the switch for the local MCP socket and the agents allowed to read Pewit. */
export interface AgentsApi {
  enabled(): Promise<boolean>;
  /** Where the `pewit-mcp` helper is inside Pewit.app, for the agent's MCP settings. */
  helperPath(): Promise<string>;
  /** Turning it off closes the socket at once; tokens are kept. */
  setEnabled(enabled: boolean): Promise<void>;
  /** Every agent, revoked ones too, the oldest first. Never their tokens. */
  list(): Promise<Agent[]>;
  /** Makes an agent that sees these Spaces. The answer holds its token, which is never shown again. */
  create(name: string, spaceIds: string[]): Promise<NewAgentToken>;
  setSpaces(id: string, spaceIds: string[]): Promise<Agent>;
  /** Refuses the agent's token from its next call. */
  revoke(id: string): Promise<Agent>;
  /** Removes a revoked agent from the list. */
  forget(id: string): Promise<void>;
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
  create: (name, spaceIds) => invoke<NewAgentToken>('agent_create', { name, spaceIds }),
  setSpaces: (id, spaceIds) => invoke<Agent>('agent_set_spaces', { id, spaceIds }),
  revoke: (id) => invoke<Agent>('agent_revoke', { id }),
  forget: async (id) => {
    await invoke('agent_forget', { id });
  },
  spaces: () => invoke<Space[]>('spaces_list', { includeArchived: false }),
  copy: (text) => invoke<boolean>('copy_text', { value: text }),
};
