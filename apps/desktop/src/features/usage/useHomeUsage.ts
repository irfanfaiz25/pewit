import { useCallback, useEffect, useRef, useState } from 'react';
import type { UsageApi } from '@/lib/ipc/usage';
import { homeUsageOf, type HomeUsage } from './homeUsage';

/** How often Home reads again while it is open (ms). */
export const HOME_USAGE_POLL_MS = 30_000;

/**
 * Agent usage for Home's dial (D-130, D-148): null while the reader is off (Home then has no dial), unread, or when a read failed. It reads when `active` turns on and then every `pollMs`; a read that a
 * newer one overtook is dropped. Nothing is read while the reader is off or Home is not open.
 */
export function useHomeUsage(
  api: Pick<UsageApi, 'enabledGet' | 'summary'>,
  active: boolean,
  pollMs: number = HOME_USAGE_POLL_MS,
): HomeUsage | null {
  const [usage, setUsage] = useState<HomeUsage | null>(null);
  const ticket = useRef(0);

  const reload = useCallback(() => {
    const mine = ++ticket.current;
    void (async () => {
      try {
        if (!(await api.enabledGet())) {
          if (mine === ticket.current) setUsage(null);
          return;
        }
        const now = Date.now();
        const summary = await api.summary(now, now);
        if (mine === ticket.current) setUsage(homeUsageOf(summary, now));
      } catch {
        // The last good numbers stay on show; a failed read says nothing.
      }
    })();
  }, [api]);

  useEffect(() => {
    if (!active) return;
    reload();
    const timer = setInterval(reload, pollMs);
    return () => clearInterval(timer);
  }, [active, reload, pollMs]);

  return usage;
}
