import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { TimerState } from '@/features/timer/useTimer';
import { revealDelayMs, revealStyle } from '@/lib/motion';
import type { DataApi } from '@/lib/ipc/data';
import type { IslandMessage } from '@/lib/ipc/island';
import { IslandArt, LOOK } from './IslandArt';

interface IslandViewProps {
  message: IslandMessage | null;
  /** The shape has grown; the words come in after it, and the art starts to move. */
  shown: boolean;
  reducedMotion: boolean;
  /** A click on the message: open what it is about. */
  onOpen: () => void;
  /** The message is dealt with (a button on it was used). */
  onDone: () => void;
  api: Pick<DataApi, 'remindersDone' | 'remindersSnooze'>;
  /** "Yes" to the one-time question about the daily update check (D-141). */
  onDailyCheck?: () => void;
  /** The timer, for the buttons of its "time is up" message. */
  timer?: TimerState;
}

interface Action {
  label: string;
  run: () => void;
  primary?: boolean;
}

/**
 * The island's message (D-073, D-140), in the row under the notch: the art of its kind, a title
 * and a line of detail, up to two buttons, and a thin line that shrinks over the time it stays
 * (held while the pointer is on it, like the message itself). A click on the words opens what it
 * is about. VoiceOver hears each message from Rust (the panel never takes the focus); the keyboard
 * way to the same actions is in the panel.
 */
export function IslandView(props: IslandViewProps) {
  // A new message is a new toast, so its art and line start over.
  return props.message ? <Toast key={props.message.id} {...props} message={props.message} /> : null;
}

function Toast({
  message,
  shown,
  reducedMotion,
  onOpen,
  onDone,
  api,
  timer,
  onDailyCheck,
}: IslandViewProps & { message: IslandMessage }) {
  const { t } = useTranslation();
  const [held, setHeld] = useState(false);
  const actions = actionsOf();
  // The art waits until the island is open, so its motion is seen.
  const still = reducedMotion || !shown;

  /** Whatever the answer, the message is dealt with; a failure still shows in the panel. */
  const settle = (work: Promise<unknown>) => void work.catch(() => {}).finally(onDone);

  function actionsOf(): Action[] {
    const reminderId = message.reminderId;
    switch (message.kind) {
      case 'reminder':
        if (!reminderId) return [];
        return [
          {
            label: t('island.snooze'),
            run: () => settle(api.remindersSnooze(reminderId, 'ten_minutes')),
          },
          {
            label: t('island.done'),
            run: () => settle(api.remindersDone(reminderId)),
            primary: true,
          },
        ];
      case 'timer': {
        const ended = timer?.timer?.ended ? timer.timer : null;
        if (!timer || !ended) return [];
        const then = (action: Parameters<TimerState['act']>[0]) => () => {
          timer.act(action);
          onDone();
        };
        return [
          { label: t('timer.more', { count: 5 }), run: then({ do: 'extend', minutes: 5 }) },
          ended.kind === 'pomodoro'
            ? {
                label: t(ended.phase === 'focus' ? 'timer.startBreak' : 'timer.startFocus'),
                run: then({ do: 'next' }),
                primary: true,
              }
            : { label: t('timer.close'), run: then({ do: 'stop' }), primary: true },
        ];
      }
      case 'checkin':
        return [{ label: t('island.action.checkin'), run: onOpen, primary: true }];
      case 'update':
        return [{ label: t('island.action.update'), run: onOpen, primary: true }];
      case 'update_ask':
        return [
          { label: t('island.action.no'), run: onDone },
          {
            label: t('island.action.turnOn'),
            run: () => {
              onDailyCheck?.();
              onDone();
            },
            primary: true,
          },
        ];
      case 'agent':
        return [{ label: t('island.action.agent'), run: onOpen, primary: true }];
      default:
        return [];
    }
  }

  return (
    <div
      className="motion-fade relative flex h-full items-center gap-3 px-5 pb-3 text-[12px]"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      style={revealStyle(
        shown,
        {
          transform: reducedMotion ? 'none' : 'translateY(-6px) scale(0.98)',
          filter: reducedMotion ? 'none' : 'blur(4px)',
        },
        revealDelayMs(),
      )}
    >
      {/* Keyed on `still`, so the one motion starts when the island has opened. */}
      <IslandArt key={String(still)} message={message} still={still} />
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        aria-label={t(`island.open.${message.kind}`, { title: message.title })}
        className="relative flex min-w-0 flex-1 cursor-default flex-col gap-0.5 text-left leading-tight"
      >
        <span className="truncate text-[13px] font-semibold text-white/95">{message.title}</span>
        {message.detail && <span className="truncate text-white/60">{message.detail}</span>}
      </button>
      {actions.length > 0 && (
        <span className="flex shrink-0 items-center gap-1.5">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              tabIndex={-1}
              onClick={action.run}
              className={`h-6 cursor-default rounded-full px-2.5 ${
                action.primary
                  ? 'bg-clay hover:bg-clay-hover text-on-clay font-semibold'
                  : 'bg-white/10 font-medium text-white/85 hover:bg-white/15'
              }`}
            >
              {action.label}
            </button>
          ))}
        </span>
      )}
      {shown && !reducedMotion && (
        <span aria-hidden="true" className="island-count" data-tone={LOOK[message.kind].tone}>
          <i
            style={
              {
                '--stay': `${message.stayMs}ms`,
                animationPlayState: held ? 'paused' : 'running',
              } as CSSProperties
            }
          />
        </span>
      )}
    </div>
  );
}
