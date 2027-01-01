import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TimerState } from '@/features/timer/useTimer';
import { revealDelayMs, revealStyle } from '@/lib/motion';
import type { DataApi } from '@/lib/ipc/data';
import type { IslandMessage } from '@/lib/ipc/island';
import type { PrayerApi } from '@/lib/ipc/prayer';
import { daysAfter } from '@/features/prayer/times';
import { CountdownRing } from './CountdownRing';
import { IslandArt, LOOK } from './IslandArt';

interface IslandViewProps {
  message: IslandMessage | null;
  /** The shape has grown; the words come in after it, and the art starts to move. */
  shown: boolean;
  reducedMotion: boolean;
  /** The height of the closed notch, which the words stay under. It belongs to the message too: a click there opens it. */
  top?: number;
  /** A click on the message: open what it is about. */
  onOpen: () => void;
  /** The message is dealt with (a button on it was used). */
  onDone: () => void;
  api: Pick<DataApi, 'remindersDone' | 'remindersSnooze'>;
  /** "Yes" to the one-time question about the daily update check (D-141). */
  onDailyCheck?: () => void;
  /** Takes back a finding that was just saved (to Recently deleted). */
  onUndoFinding?: (id: string) => Promise<void>;
  /** Answers a question about a prayer (D-177), or about when Ramadan begins (D-205). */
  prayer?: Pick<PrayerApi, 'mark' | 'later' | 'ramadan'>;
  /** The timer, for the buttons of its "time is up" message. */
  timer?: TimerState;
}

/** Kinds whose detail may take two lines. */
const WHOLE: ReadonlySet<IslandMessage['kind']> = new Set([
  'prayer_ask',
  'prayer_meeting',
  'ramadan',
  'findings_ready',
  'findings_answered',
]);

interface Action {
  label: string;
  run: () => void;
  primary?: boolean;
}

/**
 * The island's message (D-073, D-140), in the row under the notch: the art of its kind, a title
 * and a line of detail, up to two buttons, and a ring around the art that runs out over the time it stays
 * (held while the pointer is on it, like the message itself; D-154). A click on the words opens what it
 * is about. VoiceOver hears each message from Rust (the panel never takes the focus); the keyboard
 * way to the same actions is in the panel.
 */
export function IslandView(props: IslandViewProps) {
  // A new message is a new toast, so its art and ring start over.
  return props.message ? <Toast key={props.message.id} {...props} message={props.message} /> : null;
}

function Toast({
  message,
  shown,
  reducedMotion,
  top = 0,
  onOpen,
  onDone,
  api,
  timer,
  onDailyCheck,
  onUndoFinding,
  prayer,
}: IslandViewProps & { message: IslandMessage }) {
  const { t } = useTranslation();
  const [held, setHeld] = useState(false);
  const actions = actionsOf();
  const { tone } = LOOK[message.kind];
  const isWhole = WHOLE.has(message.kind);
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
      case 'stopped':
        return [{ label: t('island.action.stopped'), run: onOpen, primary: true }];
      case 'findings_ready':
      case 'findings_answered':
        return [{ label: t(`island.action.${message.kind}`), run: onOpen, primary: true }];
      case 'prayer_ask': {
        const asked = message.ask?.prayer;
        if (!asked || !prayer) return [];
        return [
          // Offered only when it would ask again.
          message.later
            ? { label: t('prayer.ask.later'), run: () => settle(prayer.later(asked)) }
            : { label: t('prayer.ask.close'), run: onDone },
          {
            label: t('prayer.ask.done'),
            run: () => settle(prayer.mark(asked, true)),
            primary: true,
          },
        ];
      }
      case 'ramadan': {
        const first = message.ramadan;
        if (!first || !prayer) return [];
        return [
          {
            label: t('prayer.ramadan.next'),
            run: () => settle(prayer.ramadan(daysAfter(first, 1), null)),
          },
          {
            label: t('prayer.ramadan.yes'),
            run: () => settle(prayer.ramadan(first, null)),
            primary: true,
          },
        ];
      }
      case 'finding': {
        const findingId = message.findingId;
        if (!findingId || !onUndoFinding) return [];
        return [{ label: t('island.undo'), run: () => settle(onUndoFinding(findingId)) }];
      }
      default:
        return [];
    }
  }

  return (
    <div
      className={`motion-fade relative flex h-full items-center text-[12px] ${
        // Its title is a sentence that may not be cut, beside two buttons.
        message.kind === 'prayer_ask' || message.kind === 'ramadan' ? 'gap-2 px-4' : 'gap-3 px-5'
      }`}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      style={{
        paddingTop: top,
        ...revealStyle(
          shown,
          {
            transform: reducedMotion ? 'none' : 'translateY(-6px) scale(0.98)',
            filter: reducedMotion ? 'none' : 'blur(4px)',
          },
          revealDelayMs(),
        ),
      }}
    >
      <span className="island-art">
        {/* Keyed on `still`, so the one motion starts when the island has opened. */}
        <IslandArt key={String(still)} message={message} still={still} />
        {!still && <CountdownRing stayMs={message.stayMs} tone={tone} held={held} />}
      </span>
      {/* Its `after` lies over the whole island, so a click beside the words counts as well. */}
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        aria-label={t(`island.open.${message.kind}`, { title: message.title })}
        className="flex min-w-0 flex-1 cursor-default flex-col gap-0.5 text-left leading-tight after:absolute after:inset-0"
      >
        <span className="truncate text-[13px] font-semibold ">{message.title}</span>
        {message.detail && (
          // Said whole: how long there is still, when the meeting is, or which finding it is about, is its point.
          <span className={`text-ink-2 ${isWhole ? 'line-clamp-2 text-balance' : 'truncate'}`}>
            {message.detail}
          </span>
        )}
      </button>
      {actions.length > 0 && (
        <span className="relative flex shrink-0 items-center gap-1.5">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              tabIndex={-1}
              onClick={action.run}
              className={`h-6 cursor-default rounded-full px-2.5 ${
                !action.primary
                  ? 'bg-raised text-ink font-medium hover:opacity-85'
                  : tone === 'ember'
                    ? 'bg-clay hover:bg-clay-hover text-on-clay font-semibold'
                    : 'bg-ink text-notch font-semibold hover:opacity-85'
              }`}
            >
              {action.label}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}
