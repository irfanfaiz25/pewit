import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { TickDial } from '@/components/ui/ticks/TickDial';
import { Lapwing } from '@/features/mascot/Lapwing';
import type { Timer, TimerKind } from '@/lib/ipc/timer';
import { useReducedMotion } from '@/lib/motion';
import { clockChangesIn, clockText, dialShare } from './time';
import { useClock, type TimerState } from './useTimer';

const KINDS: readonly TimerKind[] = ['countdown', 'stopwatch', 'pomodoro'];
const PRESETS = [5, 10, 15, 25, 45, 60];
const MAX_MINUTES = 24 * 60;
/** A hundred ticks for a length, sixty for the seconds of a stopwatch. */
const RING = { inner: 82, outer: 97, weight: 3.2 };

interface TimerTabProps {
  state: TimerState;
  /** Keeps the controls out of the tab order, and stops the clock, while the panel is closed. */
  focusable: boolean;
  /** Ticks off the todo the timer is for. */
  onDone: (todoId: string) => void;
  /** The lapwing keeps watch in the dial (unless it is Off in Settings). */
  bird?: boolean;
}

/** The island's Timer tab (D-138, D-148): choose one of the three, or look after the one that runs. */
export function TimerTab({ state, focusable, onDone, bird = false }: TimerTabProps) {
  return state.timer ? (
    <Running timer={state.timer} state={state} focusable={focusable} onDone={onDone} bird={bird} />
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
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 py-6">
      <SegmentedControl
        look="text"
        focusable={focusable}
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
              <PillButton key={preset} tabIndex={tab} onClick={() => start(preset)}>
                {t('timer.minutes', { count: preset })}
              </PillButton>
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
              className="bg-field text-ink placeholder:text-field-hint h-9 w-36 rounded-full px-4 text-[13px]"
            />
            <PillButton type="submit" tone="ember" tabIndex={tab} disabled={!valid}>
              {t('timer.start')}
            </PillButton>
          </form>
        </>
      )}
      {kind !== 'countdown' && (
        <>
          <p className="text-ink-2 text-[13px]">{t(`timer.about.${kind}`)}</p>
          <PillButton tone="ember" tabIndex={tab} onClick={() => start(null)}>
            {t('timer.start')}
          </PillButton>
        </>
      )}
    </div>
  );
}

function Running({
  timer,
  state,
  focusable,
  onDone,
  bird,
}: Required<TimerTabProps> & { timer: Timer }) {
  const { t } = useTranslation();
  const tab = focusable ? 0 : -1;
  const now = useClock(timer, clockChangesIn, focusable);
  const still = useReducedMotion() || !focusable;
  const { act } = state;
  const paused = !timer.ended && timer.runningSince === null;
  const pomodoro = timer.kind === 'pomodoro';
  const heading = pomodoro
    ? t(`timer.phase.${timer.phase}`, { round: timer.round })
    : t(`timer.kind.${timer.kind}`);
  const status = timer.ended ? t('timer.ended') : paused ? t('timer.paused') : null;
  const todo = timer.todo;
  const digits = clockText(timer, now);

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-5 pt-1">
      <TickDial
        size={236}
        rings={[
          {
            ...RING,
            count: timer.durationMs === null ? 60 : 100,
            share: dialShare(timer, now),
            tone: paused ? 'paper' : 'ember',
          },
        ]}
      >
        {bird && (
          <Lapwing
            mood={timer.ended ? 'needsYou' : 'idle'}
            moment={null}
            loop={timer.ended && !still ? 'nod' : null}
            sweat={false}
            still={still}
            size={52}
          />
        )}
        <span
          role="timer"
          className={`figures font-semibold ${digits.length > 5 ? 'text-[31px]' : 'text-[42px]'} leading-[48px] ${
            timer.ended ? 'text-clay-text' : paused ? 'text-ink-2' : ''
          }`}
        >
          {digits}
        </span>
        {/* The state is announced when it changes; the digits are not, or they would never stop. */}
        <span role="status" className="text-ink-2 text-[13px]">
          {status ? `${heading}, ${status}` : heading}
        </span>
        {todo && <span className="max-w-[124px] truncate text-[13px]">{todo.title}</span>}
      </TickDial>
      <div className="flex flex-wrap justify-center gap-2">
        <PillButton tabIndex={tab} onClick={() => act({ do: 'stop' })}>
          {t(timer.ended ? 'timer.close' : 'timer.stop')}
        </PillButton>
        {timer.ended && pomodoro && (
          <PillButton tone="ember" tabIndex={tab} onClick={() => act({ do: 'next' })}>
            {t(timer.phase === 'focus' ? 'timer.startBreak' : 'timer.startFocus')}
          </PillButton>
        )}
        {!timer.ended && (
          <PillButton
            tone="ember"
            tabIndex={tab}
            onClick={() => act({ do: paused ? 'resume' : 'pause' })}
          >
            {t(paused ? 'timer.resume' : 'timer.pause')}
          </PillButton>
        )}
        {timer.durationMs !== null && (
          <PillButton tabIndex={tab} onClick={() => act({ do: 'extend', minutes: 5 })}>
            {t('timer.more', { count: 5 })}
          </PillButton>
        )}
        {!timer.ended && pomodoro && (
          <PillButton tabIndex={tab} onClick={() => act({ do: 'next' })}>
            {t(timer.phase === 'focus' ? 'timer.skipToBreak' : 'timer.skipBreak')}
          </PillButton>
        )}
        {todo && (
          <PillButton
            tabIndex={tab}
            onClick={() => {
              onDone(todo.id);
              act({ do: 'stop' });
            }}
          >
            {t('timer.todoDone')}
          </PillButton>
        )}
      </div>
    </div>
  );
}
