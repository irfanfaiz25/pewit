import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { clockChangesIn, clockText } from './time';
import { useClock, type TimerState } from './useTimer';

/** Home's one line about a timer that is on (D-138); nothing without one. A click opens the tab. */
export function TimerStrip({
  state,
  focusable,
  onOpen,
  beside = false,
}: {
  state: TimerState;
  focusable: boolean;
  onOpen: () => void;
  /** Something else is in the row: take a fixed width, so that keeps the rest. */
  beside?: boolean;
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
      className={`flex h-10 min-w-0 cursor-default items-center gap-3 rounded-lg text-left ${beside ? 'w-[196px] shrink-0' : 'flex-1'}`}
    >
      <Icon name="timer" className="text-clay-text h-4 w-4 shrink-0" />
      <span className="figures shrink-0 text-[17px] font-semibold">{clockText(timer, now)}</span>
      <span className="text-ink-2 min-w-0 flex-1 truncate text-[12px]">
        {timer.ended || timer.runningSince === null
          ? `${label}, ${t(timer.ended ? 'timer.ended' : 'timer.paused')}`
          : label}
      </span>
    </button>
  );
}
