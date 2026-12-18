import { useCallback, useEffect, useState } from 'react';
import {
  mcpConfig,
  type Agent,
  type AgentActivity,
  type AgentsApi,
  type AgentTool,
} from '@/lib/ipc/agents';
import type { Space } from '@/lib/ipc/generated/Space';
import { toUiError, type UiError } from '@/lib/ipc/data';

export interface Agents {
  /** Null until read. */
  enabled: boolean | null;
  agents: Agent[];
  /** What agents changed, newest first. */
  activity: AgentActivity[];
  /** Where the helper is, for the setup snippet; empty until read. */
  helperPath: string;
  /** The open Spaces, to choose from. */
  spaces: Space[];
  busy: boolean;
  error: UiError | null;
  /** The token of the agent just made, until it is dismissed. It is never shown again. */
  fresh: { agent: Agent; token: string } | null;
  setEnabled: (enabled: boolean) => Promise<void>;
  create: (name: string, spaceIds: string[]) => Promise<boolean>;
  setSpaces: (agent: Agent, spaceIds: string[]) => Promise<boolean>;
  revoke: (agent: Agent) => Promise<void>;
  forget: (agent: Agent) => Promise<void>;
  setTools: (agent: Agent, tools: AgentTool[]) => Promise<boolean>;
  undo: (entry: AgentActivity) => Promise<void>;
  copyToken: () => Promise<boolean>;
  /** Copies the MCP settings with the new token in them. */
  copyConfig: () => Promise<boolean>;
  dismissToken: () => void;
}

/** The state of Settings → AI access, and what can be done there. */
export function useAgents(api: AgentsApi): Agents {
  const [enabled, setEnabledState] = useState<boolean | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [activity, setActivity] = useState<AgentActivity[]>([]);
  const [spaces, setOpenSpaces] = useState<Space[]>([]);
  const [helperPath, setHelperPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const [fresh, setFresh] = useState<Agents['fresh']>(null);

  const load = useCallback(async () => {
    try {
      const [on, list, open, helper, log] = await Promise.all([
        api.enabled(),
        api.list(),
        api.spaces(),
        api.helperPath(),
        api.activity(),
      ]);
      setEnabledState(on);
      setActivity(log);
      setHelperPath(helper);
      setAgents(list);
      setOpenSpaces(open);
    } catch (failure) {
      setError(toUiError(failure));
    }
  }, [api]);

  useEffect(() => {
    // Deferred by one tick so the load never sets state inside the effect body itself.
    const first = setTimeout(() => void load(), 0);
    // An agent's change (or an undo in another window) shows up in the log at once.
    let stop: (() => void) | null = null;
    let gone = false;
    void api
      .onChanged(() => void load())
      .then((unlisten) => {
        if (gone) unlisten();
        else stop = unlisten;
      })
      .catch(() => {
        // Without the event the log is only as fresh as the last time it was read.
      });
    return () => {
      gone = true;
      clearTimeout(first);
      stop?.();
    };
  }, [api, load]);

  /** Runs one change; reads the list again after it whatever happened. */
  const work = useCallback(
    async (change: () => Promise<void>): Promise<boolean> => {
      setBusy(true);
      try {
        await change();
        setError(null);
        return true;
      } catch (failure) {
        setError(toUiError(failure));
        return false;
      } finally {
        setBusy(false);
        await load();
      }
    },
    [load],
  );

  const setEnabled = useCallback(
    async (next: boolean) => {
      await work(() => api.setEnabled(next));
    },
    [api, work],
  );

  const create = useCallback(
    (name: string, spaceIds: string[]) =>
      work(async () => {
        setFresh(await api.create(name, spaceIds));
      }),
    [api, work],
  );

  const setSpaces = useCallback(
    (agent: Agent, spaceIds: string[]) =>
      work(async () => {
        await api.setSpaces(agent.id, spaceIds);
      }),
    [api, work],
  );

  const revoke = useCallback(
    async (agent: Agent) => {
      await work(async () => {
        await api.revoke(agent.id);
        // A token on screen that no longer works would only confuse.
        setFresh((current) => (current?.agent.id === agent.id ? null : current));
      });
    },
    [api, work],
  );

  const forget = useCallback(
    async (agent: Agent) => {
      await work(() => api.forget(agent.id));
    },
    [api, work],
  );

  const setTools = useCallback(
    (agent: Agent, tools: AgentTool[]) =>
      work(async () => {
        await api.setTools(agent.id, tools);
      }),
    [api, work],
  );

  const undo = useCallback(
    async (entry: AgentActivity) => {
      await work(async () => {
        await api.undo(entry.id);
      });
    },
    [api, work],
  );

  const copyToken = useCallback(async () => (fresh ? api.copy(fresh.token) : false), [api, fresh]);
  const copyConfig = useCallback(
    async () => (fresh ? api.copy(mcpConfig(helperPath, fresh.token)) : false),
    [api, fresh, helperPath],
  );
  const dismissToken = useCallback(() => setFresh(null), []);

  return {
    enabled,
    agents,
    activity,
    helperPath,
    spaces,
    busy,
    error,
    fresh,
    setEnabled,
    create,
    setSpaces,
    revoke,
    forget,
    setTools,
    undo,
    copyToken,
    copyConfig,
    dismissToken,
  };
}
