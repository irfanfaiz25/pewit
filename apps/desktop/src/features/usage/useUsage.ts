import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  UsageApi,
  UsageBudgets,
  UsageSessionView,
  UsageStatus,
  UsageSummary,
} from '@/lib/ipc/usage';
import { startOfDay } from './format';

export type UsageRange = 'today' | 'week';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** While the first read of a long history runs, look again this often (ms). */
const READING_POLL_MS = 2000;

export interface Usage {
  /** Null until known. */
  enabled: boolean | null;
  status: UsageStatus | null;
  budgets: UsageBudgets;
  summary: UsageSummary | null;
  sessions: UsageSessionView[];
  /** When the numbers were read (ms): what "5 minutes ago" is measured from. 0 before the first read. */
  now: number;
  /** A read failed; the last good numbers stay on show. */
  failed: boolean;
  /** A change (on, off, budget, read again) is on its way. */
  busy: boolean;
  setEnabled: (enabled: boolean) => Promise<void>;
  setBudgets: (budgets: UsageBudgets) => Promise<boolean>;
  rescan: () => Promise<void>;
  reload: () => void;
}

const NO_BUDGETS: UsageBudgets = { fiveHour: 0, sevenDay: 0 };

/**
 * Agent usage as a screen needs it (Phase 17D): whether the reader is on, what it has read, the sums for a range, the
 * newest sessions and the budgets. It reads again when `active` turns on and then every `pollMs` (sooner while the
 * first read of a long history is still running); a read that a newer one overtook is dropped. Nothing is read while
 * the reader is off.
 */
export function useUsage(
  api: UsageApi,
  options: { active: boolean; range: UsageRange; pollMs?: number },
): Usage {
  const { active, range, pollMs = 20_000 } = options;
  const [enabled, setEnabledState] = useState<boolean | null>(null);
  const [status, setStatus] = useState<UsageStatus | null>(null);
  const [budgets, setBudgetsState] = useState<UsageBudgets>(NO_BUDGETS);
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [sessions, setSessions] = useState<UsageSessionView[]>([]);
  const [readAt, setReadAt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const ticket = useRef(0);

  const reload = useCallback(() => {
    const mine = ++ticket.current;
    const stale = () => mine !== ticket.current;
    void (async () => {
      try {
        const on = await api.enabledGet();
        if (stale()) return;
        setEnabledState(on);
        if (!on) {
          setStatus(null);
          setSummary(null);
          setSessions([]);
          setFailed(false);
          return;
        }
        const now = Date.now();
        const from = range === 'today' ? startOfDay(now) : now - WEEK_MS;
        const [nextStatus, nextSummary, nextSessions, nextBudgets] = await Promise.all([
          api.status(),
          api.summary(from, now + 60_000),
          api.sessions(20),
          api.budgetsGet(),
        ]);
        if (stale()) return;
        setStatus(nextStatus);
        setSummary(nextSummary);
        setSessions(nextSessions);
        setBudgetsState(nextBudgets);
        setReadAt(now);
        setFailed(false);
      } catch {
        if (!stale()) setFailed(true);
      }
    })();
  }, [api, range]);

  useEffect(() => {
    if (active) reload();
  }, [active, reload]);

  // The reader says when it counted something new: look at once instead of waiting for the next poll.
  useEffect(() => {
    if (!active) return;
    let off: (() => void) | undefined;
    let gone = false;
    void api
      .onChanged(reload)
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [api, active, reload]);

  const reading = status?.reading === true;
  useEffect(() => {
    if (!active || enabled !== true) return;
    const timer = setInterval(reload, reading ? READING_POLL_MS : pollMs);
    return () => clearInterval(timer);
  }, [active, enabled, reading, pollMs, reload]);

  const change = useCallback(
    async (work: () => Promise<unknown>): Promise<boolean> => {
      setBusy(true);
      try {
        await work();
        setFailed(false);
        return true;
      } catch {
        setFailed(true);
        return false;
      } finally {
        setBusy(false);
        reload();
      }
    },
    [reload],
  );

  const setEnabled = useCallback(
    async (next: boolean) => {
      await change(() => api.enabledSet(next));
    },
    [api, change],
  );
  const setBudgets = useCallback(
    (next: UsageBudgets) =>
      change(async () => {
        setBudgetsState(await api.budgetsSet(next));
      }),
    [api, change],
  );
  const rescan = useCallback(async () => {
    await change(() => api.rescan());
  }, [api, change]);

  return {
    enabled,
    status,
    budgets,
    summary,
    sessions,
    now: readAt,
    failed,
    busy,
    setEnabled,
    setBudgets,
    rescan,
    reload,
  };
}
