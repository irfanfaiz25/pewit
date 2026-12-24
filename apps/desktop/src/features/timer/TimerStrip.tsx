import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { clockChangesIn, clockText } from './time';
import { useClock, type TimerState } from './useTimer';

/** Home's one line about a timer that is on (D-138); nothing without one. A click opens the tab. */
export function TimerStrip({
  state,
  focusable,
  onOpen,
}: {
  state: TimerState;
  focusable: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const { timer } = state;
  const now = useClock(timer, clockChangesIn, focusable);
  if (!timer) return null;
  const label =
    timer.todo?.title ??
    (timer.kind === 'pomodoro'
      ? t(`timer.phase.${timer.phase}`, { round: timer.round })
      : t(`timer.kind.${timer.kind}`));
  return (
    <button
      type="button"
      tabIndex={focusable ? 0 : -1}
      onClick={onOpen}
      className="flex h-9 w-full shrink-0 cursor-default items-center gap-2 rounded-lg bg-white/5 px-3 text-left text-[12px] text-white hover:bg-white/10"
    >
      <Icon name="timer" className="text-clay-text h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {(timer.ended || timer.runningSince === null) && (
        <span className="text-white/55">{t(timer.ended ? 'timer.ended' : 'timer.paused')}</span>
      )}
      <span className="shrink-0 font-mono tabular-nums">{clockText(timer, now)}</span>
    </button>
  );
}
