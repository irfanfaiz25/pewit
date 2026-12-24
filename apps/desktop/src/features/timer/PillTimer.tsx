import type { Timer } from '@/lib/ipc/timer';
import { pillChangesIn, pillText } from './time';
import { useClock } from './useTimer';

/** The time of a running timer in the closed pill. Decorative: the notch button names it. */
export function PillTimer({ timer, shown }: { timer: Timer; shown: boolean }) {
  const now = useClock(timer, pillChangesIn, shown);
  const tone = timer.ended
    ? 'bg-clay text-on-clay'
    : timer.runningSince === null
      ? 'bg-white/10 text-white/55'
      : 'bg-white/10 text-white';
  return (
    <span
      data-testid="pill-timer"
      className={`block min-w-5 rounded-full px-1.5 text-center font-mono text-[11px] leading-5 font-semibold tabular-nums ${tone}`}
    >
      {pillText(timer, now)}
    </span>
  );
}
