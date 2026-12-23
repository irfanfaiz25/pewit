import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { revealDelayMs, revealStyle } from '@/lib/motion';
import type { DataApi } from '@/lib/ipc/data';
import type { IslandKind, IslandMessage } from '@/lib/ipc/island';
import { ActivityToast } from './ActivityToast';

const ICONS: Record<IslandKind, IconName> = {
  copied: 'check',
  reminder: 'bell',
  checkin: 'message',
  update: 'download',
  agent: 'edit',
  agent_started: 'bot',
  agent_finished: 'check',
  timer: 'timer',
};

interface IslandViewProps {
  message: IslandMessage | null;
  /** The shape has grown; the words come in after it. */
  shown: boolean;
  reducedMotion: boolean;
  /** A click on the message: open what it is about. */
  onOpen: () => void;
  /** The message is dealt with (Done or Snooze on a reminder). */
  onDone: () => void;
  api: Pick<DataApi, 'remindersDone' | 'remindersSnooze'>;
}

/**
 * The words of the island (D-073), in the row under the notch: an icon, a title and a line of
 * detail, and Done and Snooze for a reminder. A click anywhere else opens what it is about.
 * VoiceOver hears each message from Rust (the panel never takes the focus); the keyboard way to a
 * reminder is the panel's reminders bar.
 */
export function IslandView({
  message,
  shown,
  reducedMotion,
  onOpen,
  onDone,
  api,
}: IslandViewProps) {
  const { t } = useTranslation();
  if (!message) return null;
  if (message.kind === 'agent_started' || message.kind === 'agent_finished') {
    return (
      <ActivityToast
        message={message}
        shown={shown}
        reducedMotion={reducedMotion}
        onOpen={onOpen}
      />
    );
  }
  const reminderId = message.kind === 'reminder' ? message.reminderId : null;
  const act = (work: Promise<unknown>) => {
    // Whatever the answer, the message is dealt with; a failure still shows in the panel's bar.
    void work.catch(() => {}).finally(onDone);
  };
  return (
    <div
      className="motion-fade flex h-full items-center gap-2.5 px-4 text-[12px]"
      style={revealStyle(
        shown,
        {
          transform: reducedMotion ? 'none' : 'translateY(-6px) scale(0.98)',
          filter: reducedMotion ? 'none' : 'blur(4px)',
        },
        revealDelayMs(),
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        aria-label={t(`island.open.${message.kind}`, { title: message.title })}
        className="flex min-w-0 flex-1 cursor-default items-center gap-2.5 text-left"
      >
        <span
          aria-hidden="true"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
            message.kind === 'copied' ? 'bg-white/10 text-white' : 'bg-clay text-white'
          }`}
        >
          <Icon name={ICONS[message.kind]} size="sm" className="h-3.5 w-3.5" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-white/95">{message.title}</span>
          {message.detail && <span className="truncate text-white/60">{message.detail}</span>}
        </span>
      </button>
      {reminderId && (
        <span className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => act(api.remindersSnooze(reminderId, 'ten_minutes'))}
            className="h-6 cursor-default rounded-full bg-white/10 px-2.5 font-medium text-white/85 hover:bg-white/15"
          >
            {t('island.snooze')}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => act(api.remindersDone(reminderId))}
            className="bg-clay hover:bg-clay-hover h-6 cursor-default rounded-full px-2.5 font-semibold text-white"
          >
            {t('island.done')}
          </button>
        </span>
      )}
    </div>
  );
}
