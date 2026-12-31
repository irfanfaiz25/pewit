import { useCallback, useEffect, useState } from 'react';
import {
  type Agent,
  type AgentActivity,
  type AgentsApi,
  type AgentTool,
  type Approval,
} from '@/lib/ipc/agents';
import type { Space } from '@/lib/ipc/generated/Space';
import { toUiError, type UiError } from '@/lib/ipc/data';

export interface Agents {
  /** Null until read. */
  enabled: boolean | null;
  agents: Agent[];
  /** What agents changed, newest first. */
  activity: AgentActivity[];
  /** Links agents asked for, waiting for an answer. */
  approvals: Approval[];
  /** Agents of before an update read more now, and the person was not told yet (D-211). */
  news: boolean;
  dismissNews: () => Promise<void>;
  /** Where the helper is, for the setup snippet; empty until read. */
  helperPath: string;
  /** The open Spaces, to choose from. */
  spaces: Space[];
  busy: boolean;
  error: UiError | null;
  /** The token of the agent just made, until it is dismissed. It is never shown again. */
  fresh: { agent: Agent; token: string } | null;
  setEnabled: (enabled: boolean) => Promise<void>;
  create: (name: string, spaceIds: string[], tools: AgentTool[]) => Promise<boolean>;
  /** Ends the agent's token and makes a new one with the same name, Spaces and tools; it becomes `fresh`. */
  rotate: (agent: Agent) => Promise<boolean>;
  setSpaces: (agent: Agent, spaceIds: string[]) => Promise<boolean>;
  revoke: (agent: Agent) => Promise<void>;
  forget: (agent: Agent) => Promise<void>;
  setTools: (agent: Agent, tools: AgentTool[]) => Promise<boolean>;
  undo: (entry: AgentActivity) => Promise<void>;
  approve: (approval: Approval) => Promise<boolean>;
  deny: (approval: Approval) => Promise<void>;
  /** Puts text on the clipboard; false when it was refused. */
  copy: (text: string) => Promise<boolean>;
  dismissToken: () => void;
}

/** The state of Settings → AI access, and what can be done there. */
export function useAgents(api: AgentsApi): Agents {
  const [enabled, setEnabledState] = useState<boolean | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [activity, setActivity] = useState<AgentActivity[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [spaces, setOpenSpaces] = useState<Space[]>([]);
  const [news, setNews] = useState(false);
  const [helperPath, setHelperPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const [fresh, setFresh] = useState<Agents['fresh']>(null);

  const load = useCallback(async () => {
    try {
      const [on, list, open, helper, log, asked, told] = await Promise.all([
        api.enabled(),
        api.list(),
        api.spaces(),
        api.helperPath(),
        api.activity(),
        api.approvals(),
        api.news(),
      ]);
      setEnabledState(on);
      setActivity(log);
      setApprovals(asked);
      setNews(told);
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

  // A request nobody answers ends after two minutes: read again just after the first one ends, so it leaves.
  useEffect(() => {
    if (approvals.length === 0) return;
    const first = Math.min(...approvals.map((approval) => approval.expiresAt));
    const timer = setTimeout(() => void load(), Math.max(0, first - Date.now()) + 250);
    return () => clearTimeout(timer);
  }, [approvals, load]);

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
    (name: string, spaceIds: string[], tools: AgentTool[]) =>
      work(async () => {
        setFresh(await api.create(name, spaceIds, tools));
      }),
    [api, work],
  );

  const rotate = useCallback(
    (agent: Agent) =>
      work(async () => {
        setFresh(await api.rotate(agent.id));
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

  const approve = useCallback(
    (approval: Approval) =>
      work(async () => {
        await api.approve(approval.id);
      }),
    [api, work],
  );

  const deny = useCallback(
    async (approval: Approval) => {
      await work(() => api.deny(approval.id));
    },
    [api, work],
  );

  const dismissNews = useCallback(async () => {
    await work(() => api.newsSeen());
  }, [api, work]);

  const copy = useCallback((text: string) => api.copy(text), [api]);
  const dismissToken = useCallback(() => setFresh(null), []);

  return {
    enabled,
    agents,
    activity,
    approvals,
    news,
    dismissNews,
    helperPath,
    spaces,
    busy,
    error,
    fresh,
    setEnabled,
    create,
    rotate,
    setSpaces,
    revoke,
    forget,
    setTools,
    undo,
    approve,
    deny,
    copy,
    dismissToken,
  };
}
