import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarApi, CalendarEvent, CalendarState } from '@/lib/ipc/calendar';

export interface Calendar {
  /** Null until known. */
  state: CalendarState | null;
  events: CalendarEvent[];
  /** When the events were read (ms): what "in 12 min" is measured from. 0 before the first read. */
  now: number;
  /** A read failed; the last good events stay on show. */
  failed: boolean;
  /** Turning it on or off is on its way (the permission dialog may be open). */
  busy: boolean;
  setEnabled: (enabled: boolean) => Promise<void>;
  join: (id: string) => Promise<void>;
  reload: () => void;
}

/**
 * "Next up" as a screen needs it (D-121). While `active` it reads the switch and, when `withEvents` and the switch is
 * on, the next events, again every `pollMs` and when macOS says that they changed. A read that a newer one overtook is dropped. Nothing is read while the
 * switch is off.
 */
export function useCalendar(
  api: CalendarApi,
  options: { active: boolean; withEvents: boolean; pollMs?: number },
): Calendar {
  const { active, withEvents, pollMs = 60_000 } = options;
  const [state, setState] = useState<CalendarState | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [readAt, setReadAt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const ticket = useRef(0);

  const reload = useCallback(() => {
    const mine = ++ticket.current;
    void (async () => {
      try {
        const next = await api.state();
        if (mine !== ticket.current) return;
        setState(next);
        if (!next.enabled || next.access !== 'granted' || !withEvents) {
          setEvents([]);
          setFailed(false);
          return;
        }
        const list = await api.next();
        if (mine !== ticket.current) return;
        setEvents(list);
        setReadAt(Date.now());
        setFailed(false);
      } catch {
        if (mine === ticket.current) setFailed(true);
      }
    })();
  }, [api, withEvents]);

  useEffect(() => {
    if (!active) return;
    reload();
    const timer = setInterval(reload, pollMs);
    const listening = api.onChanged(reload);
    // Without it the timer still reads.
    listening.catch(() => {});
    return () => {
      clearInterval(timer);
      void listening.then((stop) => stop()).catch(() => {});
    };
  }, [active, api, reload, pollMs]);

  const setEnabled = useCallback(
    async (enabled: boolean) => {
      setBusy(true);
      try {
        setState(await api.enabledSet(enabled));
        setFailed(false);
        reload();
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
    },
    [api, reload],
  );

  const join = useCallback(
    async (id: string) => {
      try {
        await api.join(id);
      } catch {
        setFailed(true);
      }
    },
    [api],
  );

  return { state, events, now: readAt, failed, busy, setEnabled, join, reload };
}
