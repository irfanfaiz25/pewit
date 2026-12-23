import { useCallback, useEffect, useState } from 'react';
import type { Timer, TimerAction, TimerApi } from '@/lib/ipc/timer';

export interface TimerState {
  timer: Timer | null;
  /** A refused or failed action leaves the timer as Rust has it. */
  act: (action: TimerAction) => void;
}

export function useTimer(api: TimerApi): TimerState {
  const [timer, setTimer] = useState<Timer | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    const read = () =>
      void api
        .get()
        .then((next) => !gone && setTimer(next))
        .catch(() => {});
    void api
      .onChanged((next) => !gone && setTimer(next))
      .then((stop) => {
        if (gone) stop();
        else off = stop;
        read();
      })
      .catch(read);
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);
  const act = useCallback(
    (action: TimerAction) => {
      void api
        .act(action)
        .then(setTimer)
        .catch(() => api.get().then(setTimer))
        .catch(() => {});
    },
    [api],
  );
  return { timer, act };
}

/**
 * The current time, read again each time the label it feeds can change (`changesIn`), and not at
 * all while `active` is false: nothing ticks for a timer nobody sees.
 */
export function useClock(
  timer: Timer | null,
  changesIn: (timer: Timer, now: number) => number | null,
  active: boolean,
): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !timer) return;
    let handle: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      const wait = changesIn(timer, at);
      if (wait !== null) handle = setTimeout(tick, wait);
    };
    // At once, so a panel that just opened never shows the time it closed at.
    handle = setTimeout(tick, 0);
    return () => clearTimeout(handle);
  }, [active, timer, changesIn]);
  return now;
}
