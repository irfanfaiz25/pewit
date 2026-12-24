import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { Timer, TimerKind } from '@/lib/ipc/timer';
import { clockChangesIn, clockText } from './time';
import { useClock, type TimerState } from './useTimer';

const KINDS: readonly TimerKind[] = ['countdown', 'stopwatch', 'pomodoro'];
const PRESETS = [5, 10, 15, 25, 45, 60];
const MAX_MINUTES = 24 * 60;

const quiet =
  'h-8 cursor-default rounded-full bg-white/10 px-3.5 text-[12px] font-medium text-white/85 hover:bg-white/15 disabled:opacity-50';
const loud =
  'bg-clay hover:bg-clay-hover text-on-clay h-8 cursor-default rounded-full px-4 text-[12px] font-semibold disabled:opacity-50';

interface TimerTabProps {
  state: TimerState;
  /** Keeps the controls out of the tab order, and stops the clock, while the panel is closed. */
  focusable: boolean;
  /** Ticks off the todo the timer is for. */
  onDone: (todoId: string) => void;
}

/** The island's Timer tab (D-138): choose one of the three, or look after the one that runs. */
export function TimerTab({ state, focusable, onDone }: TimerTabProps) {
  return state.timer ? (
    <Running timer={state.timer} state={state} focusable={focusable} onDone={onDone} />
  ) : (
    <Start state={state} focusable={focusable} />
  );
}

function Start({ state, focusable }: { state: TimerState; focusable: boolean }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<TimerKind>('countdown');
  const [custom, setCustom] = useState('');
  const tab = focusable ? 0 : -1;
  const minutes = Number(custom);
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_MINUTES;
  const start = (length: number | null) =>
    state.act({ do: 'start', kind, minutes: length, todo: null });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) start(minutes);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 text-white">
      <SegmentedControl
        label={t('timer.kind.label')}
        options={KINDS}
        value={kind}
        onChange={setKind}
        renderOption={(option) => t(`timer.kind.${option}`)}
      />
      {kind === 'countdown' && (
        <>
          <div className="flex flex-wrap justify-center gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                tabIndex={tab}
                className={quiet}
                onClick={() => start(preset)}
              >
                {t('timer.minutes', { count: preset })}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="flex items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              tabIndex={tab}
              value={custom}
              onChange={(event) => setCustom(event.target.value.replace(/\D/g, '').slice(0, 4))}
              aria-label={t('timer.custom')}
              placeholder={t('timer.custom')}
              className="h-8 w-36 rounded-full bg-white/10 px-3.5 text-[12px] text-white placeholder:text-white/45"
            />
            <button type="submit" tabIndex={tab} disabled={!valid} className={loud}>
              {t('timer.start')}
            </button>
          </form>
        </>
      )}
      {kind !== 'countdown' && (
        <>
          <p className="text-[12px] text-white/60">{t(`timer.about.${kind}`)}</p>
          <button type="button" tabIndex={tab} className={loud} onClick={() => start(null)}>
            {t('timer.start')}
          </button>
        </>
      )}
    </div>
  );
}

function Running({ timer, state, focusable, onDone }: TimerTabProps & { timer: Timer }) {
  const { t } = useTranslation();
  const tab = focusable ? 0 : -1;
  const now = useClock(timer, clockChangesIn, focusable);
  const paused = !timer.ended && timer.runningSince === null;
  const pomodoro = timer.kind === 'pomodoro';
  const heading = pomodoro
    ? t(`timer.phase.${timer.phase}`, { round: timer.round })
    : t(`timer.kind.${timer.kind}`);
  const status = timer.ended ? t('timer.ended') : paused ? t('timer.paused') : null;
  const todo = timer.todo;

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-white">
      {/* The state is announced when it changes; the digits are not, or they would never stop. */}
      <p role="status" className="text-[12px] font-medium text-white/60">
        {status ? `${heading} · ${status}` : heading}
      </p>
      <p
        role="timer"
        className={`font-mono text-[44px] leading-none tabular-nums ${
          timer.ended ? 'text-clay-text' : paused ? 'text-white/55' : ''
        }`}
      >
        {clockText(timer, now)}
      </p>
      {todo && <p className="max-w-full truncate text-[13px] text-white/85">{todo.title}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        {timer.ended && pomodoro && (
          <button
            type="button"
            tabIndex={tab}
            className={loud}
            onClick={() => state.act({ do: 'next' })}
          >
            {t(timer.phase === 'focus' ? 'timer.startBreak' : 'timer.startFocus')}
          </button>
        )}
        {!timer.ended && (
          <button
            type="button"
            tabIndex={tab}
            className={loud}
            onClick={() => state.act({ do: paused ? 'resume' : 'pause' })}
          >
            {t(paused ? 'timer.resume' : 'timer.pause')}
          </button>
        )}
        {timer.durationMs !== null && (
          <button
            type="button"
            tabIndex={tab}
            className={quiet}
            onClick={() => state.act({ do: 'extend', minutes: 5 })}
          >
            {t('timer.more', { count: 5 })}
          </button>
        )}
        {!timer.ended && pomodoro && (
          <button
            type="button"
            tabIndex={tab}
            className={quiet}
            onClick={() => state.act({ do: 'next' })}
          >
            {t(timer.phase === 'focus' ? 'timer.skipToBreak' : 'timer.skipBreak')}
          </button>
        )}
        {todo && (
          <button
            type="button"
            tabIndex={tab}
            className={quiet}
            onClick={() => {
              onDone(todo.id);
              state.act({ do: 'stop' });
            }}
          >
            {t('timer.todoDone')}
          </button>
        )}
        <button
          type="button"
          tabIndex={tab}
          className={quiet}
          onClick={() => state.act({ do: 'stop' })}
        >
          {t(timer.ended ? 'timer.close' : 'timer.stop')}
        </button>
      </div>
    </div>
  );
}
