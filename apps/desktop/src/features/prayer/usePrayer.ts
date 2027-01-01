import { useCallback, useEffect, useRef, useState } from 'react';
import type { Prayer, PrayerApi, PrayerPrefs, PrayerState } from '@/lib/ipc/prayer';
import { isPast } from './near';

const MINUTE = 60_000;
/** A little after the minute, so the read is never still in the one before. */
const AFTER = 50;

type Change = Partial<PrayerPrefs> | ((prefs: PrayerPrefs) => Partial<PrayerPrefs>);

interface Options {
  /** They are on the screen: read at each new minute. */
  active: boolean;
  /** The minute the page shows (ms). What was read is read again when it is about a moment before it. */
  clock?: number;
}

export interface PrayerView {
  /** Null until known. */
  state: PrayerState | null;
  /** When `state` was read (ms): what "in 12 min" is measured from. */
  now: number;
  /** The last thing the person asked for could not be done. */
  failed: boolean;
  /** Changes a part of the choice; a function gets the choice as it is by then. */
  setPrefs: (part: Change) => Promise<void>;
  /** Asks for this year and the next again. */
  update: () => Promise<void>;
  retry: () => Promise<void>;
  /** Marks the prayer that is on now as prayed, or takes that back. */
  mark: (prayer: Prayer, done: boolean) => Promise<void>;
  /** Rests the questions until a day, or goes on now with null. */
  pause: (until: string | null) => Promise<void>;
  /** Says when Ramadan begins (`YYYY-MM-DD`), and how many days it has when that is known. */
  setRamadan: (first: string, days?: number) => Promise<void>;
}

/**
 * Prayer times as a window needs them (Phase 20D). It reads once and when something changed. Only while `active` (they are on
 * the screen) it reads again at each new minute, so the time left, the next prayer and the day are always those of one moment,
 * also after a sleep; otherwise there is no timer of its own: with `clock` it reads once a prayer began or the day is another. A read that a newer one overtook is dropped.
 */
export function usePrayer(api: PrayerApi, { active, clock }: Options): PrayerView {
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

  const past = clock !== undefined && isPast(view.state, clock);
  useEffect(() => {
    // Once for each minute it is so, not again and again while the new times are not known.
    if (past) read();
  }, [clock, past, read]);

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
  /** A choice on its way: a second one right after builds on it. */
  const sent = useRef<PrayerPrefs | null>(null);
  const setPrefs = useCallback(
    async (part: Change) => {
      const from = sent.current ?? prefs;
      if (!from) return;
      const next = { ...from, ...(typeof part === 'function' ? part(from) : part) };
      sent.current = next;
      await ask(() => api.set(next));
      if (sent.current === next) sent.current = null;
    },
    [api, ask, prefs],
  );
  const update = useCallback(() => ask(() => api.update()), [api, ask]);
  const retry = useCallback(() => ask(() => api.retry()), [api, ask]);

  const mark = useCallback(
    (prayer: Prayer, done: boolean) => ask(() => api.mark(prayer, done)),
    [api, ask],
  );
  const pause = useCallback((until: string | null) => ask(() => api.pause(until)), [api, ask]);
  const setRamadan = useCallback(
    (first: string, days?: number) => ask(() => api.ramadan(first, days ?? null)),
    [api, ask],
  );

  return { ...view, failed, setPrefs, update, retry, mark, pause, setRamadan };
}
