import { useCallback, useEffect, useRef, useState } from 'react';
import type { PrayerApi, PrayerPrefs, PrayerState } from '@/lib/ipc/prayer';

const MINUTE = 60_000;
/** A little after the minute, so the read is never still in the one before. */
const AFTER = 50;

export interface PrayerView {
  /** Null until known. */
  state: PrayerState | null;
  /** When `state` was read (ms): what "in 12 min" is measured from. */
  now: number;
  /** The last thing the person asked for could not be done. */
  failed: boolean;
  setPrefs: (part: Partial<PrayerPrefs>) => Promise<void>;
  /** Asks for this year and the next again. */
  update: () => Promise<void>;
  retry: () => Promise<void>;
}

/**
 * Prayer times as a window needs them (Phase 20D). It reads once and when something changed. Only while `active` (they are on
 * the screen) it reads again at each new minute, so the time left, the next prayer and the day are always those of one moment,
 * also after a sleep; otherwise there is no timer. A read that a newer one overtook is dropped.
 */
export function usePrayer(api: PrayerApi, { active }: { active: boolean }): PrayerView {
  const [view, setView] = useState<{ state: PrayerState | null; now: number }>({
    state: null,
    now: 0,
  });
  const [failed, setFailed] = useState(false);
  const ticket = useRef(0);

  const take = useCallback((ask: () => Promise<PrayerState>) => {
    const mine = ++ticket.current;
    return ask().then((state) => {
      if (mine === ticket.current) setView({ state, now: Date.now() });
    });
  }, []);
  const read = useCallback(() => {
    // The last good times stay when a read fails.
    void take(() => api.get()).catch(() => {});
  }, [api, take]);

  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void api
      .onChanged(read)
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    read();
    return () => {
      gone = true;
      ticket.current += 1;
      off?.();
    };
  }, [api, read]);

  const on = active && view.state?.prefs.enabled === true;
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(
        () => {
          read();
          next();
        },
        MINUTE - (Date.now() % MINUTE) + AFTER,
      );
    };
    read();
    next();
    return () => clearTimeout(timer);
  }, [on, read]);

  const ask = useCallback(
    async (work: () => Promise<PrayerState>) => {
      try {
        await take(work);
        setFailed(false);
      } catch {
        setFailed(true);
        read();
      }
    },
    [read, take],
  );
  const prefs = view.state?.prefs;
  const setPrefs = useCallback(
    async (part: Partial<PrayerPrefs>) => {
      if (prefs) await ask(() => api.set({ ...prefs, ...part }));
    },
    [api, ask, prefs],
  );
  const update = useCallback(() => ask(() => api.update()), [api, ask]);
  const retry = useCallback(() => ask(() => api.retry()), [api, ask]);

  return { ...view, failed, setPrefs, update, retry };
}
