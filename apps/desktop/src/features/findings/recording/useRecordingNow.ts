import { useEffect, useState } from 'react';
import type { RecordingNow, RecordingNowApi } from '@/lib/ipc/record';

interface Heard {
  now: RecordingNow;
  /** When it was heard, on the clock of the page. */
  at: number;
}

export interface RecordingShown {
  /** How long it has been running, down to a whole second. */
  ms: number;
  maxMs: number;
  finishing: boolean;
}

/** The recording that runs now, or `null`. Rust says when it starts and ends; the seconds between are counted here. */
export function useRecordingNow(api: RecordingNowApi): RecordingShown | null {
  const [heard, setHeard] = useState<Heard | null>(null);
  const [clock, setClock] = useState(0);

  useEffect(() => {
    let gone = false;
    let told = false;
    let off: (() => void) | undefined;
    const take = (now: RecordingNow | null) => {
      if (gone) return;
      const at = performance.now();
      setHeard(now && { now, at });
      setClock(at);
    };
    void api
      .onChanged((now) => {
        told = true;
        take(now);
      })
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    // What it is already; news that came meanwhile is newer.
    api.now().then(
      (now) => !told && take(now),
      () => undefined,
    );
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);

  const runs = heard !== null && !heard.now.finishing;
  const ms = heard === null ? 0 : heard.now.ms + (runs ? clock - heard.at : 0);
  const over = heard !== null && ms >= heard.now.maxMs;
  useEffect(() => {
    if (!runs || over) return;
    const timer = setTimeout(() => setClock(performance.now()), 1000 - (ms % 1000) + 5);
    return () => clearTimeout(timer);
  }, [runs, over, ms]);

  return (
    heard && {
      ms: Math.min(Math.floor(ms / 1000) * 1000, heard.now.maxMs),
      maxMs: heard.now.maxMs,
      finishing: heard.now.finishing,
    }
  );
}
