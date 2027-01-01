import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import type { Reminder, SnoozePreset } from '@/lib/ipc/data';
import { formatDue, type LocalNow } from '@/features/todos/due';
import type { RemindersState } from './useReminders';

const PRESETS: readonly SnoozePreset[] = ['ten_minutes', 'one_hour', 'tomorrow'];
/** More waiting reminders than this are summarised, so the bar never takes over the panel. */
const MAX_WAITING = 2;

interface RemindersBarProps {
  reminders: RemindersState;
  now: LocalNow;
  /** Only what fired shows. The coming ones stand with the todos, and on Home's day line. */
  firedOnly?: boolean;
  /** Opens the todo a reminder is about. */
  onOpenTodo?: (id: string) => void;
}

/** What a reminder is about; for a todo a button that opens it. */
function Title({
  reminder,
  text,
  className,
  onOpenTodo,
}: {
  reminder: Reminder;
  text: string;
  className: string;
  onOpenTodo?: (id: string) => void;
}) {
  const { target } = reminder;
  if (target?.kind !== 'todo' || !onOpenTodo) return <span className={className}>{text}</span>;
  return (
    <button
      type="button"
      data-open-todo={target.id}
      onClick={() => onOpenTodo(target.id)}
      className={`text-left ${className}`}
    >
      {text}
    </button>
  );
}

/** The title to show: reminders about a note without a title have none. */
function useTitle() {
  const { t } = useTranslation();
  return (reminder: Reminder) => reminder.title || t('reminders.untitled');
}

/** When a reminder fires, as a short label ("Today 9:00 AM"), with a repeat hint. */
function useWhen(now: LocalNow) {
  const { t, i18n } = useTranslation();
  return (reminder: Reminder) => {
    const text = formatDue(reminder.date, reminder.time, now, i18n.language)?.text ?? '';
    return reminder.repeat === 'none'
      ? text
      : `${text} · ${t(`reminders.repeat.${reminder.repeat}`)}`;
  };
}

/**
 * Reminders at the top of a panel: the ones that fired and wait (snooze or done), then one line
 * for the next reminder that opens the whole list.
 */
export function RemindersBar({ reminders, now, firedOnly = false, onOpenTodo }: RemindersBarProps) {
  const { t } = useTranslation();
  const titleOf = useTitle();
  const whenOf = useWhen(now);
  const [open, setOpen] = useState(false);
  const { waiting, lastDeleted } = reminders;
  const next = firedOnly ? null : reminders.next;
  const shown = waiting.slice(0, MAX_WAITING);
  const upcoming = reminders.reminders.filter((item) => item.state === 'scheduled');

  if (waiting.length === 0 && !next && !lastDeleted) return null;

  return (
    <section
      aria-label={t('reminders.title')}
      className="relative z-10 mb-2 flex shrink-0 flex-col gap-1.5"
    >
      <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
        {shown.map((reminder) => (
          <div
            key={reminder.id}
            className="bg-card flex h-11 items-center gap-2 rounded-xl px-3.5 text-[13px]"
          >
            <Icon name="bell" className="text-clay-text h-4 w-4 shrink-0" />
            <Title
              reminder={reminder}
              text={t('reminders.waiting', { title: titleOf(reminder) })}
              className="min-w-0 flex-1 truncate font-medium"
              onOpenTodo={onOpenTodo}
            />
            <DropdownMenu
              label={t('reminders.snoozeLabel', { title: titleOf(reminder) })}
              items={PRESETS.map((preset) => ({
                key: preset,
                label: t(`reminders.presets.${preset}`),
                onSelect: () => reminders.snooze(reminder, preset),
              }))}
              className="bg-raised text-ink hover:bg-ink/20 h-7 shrink-0 rounded-full px-3 text-[12px] font-medium"
            >
              {t('reminders.snooze')}
            </DropdownMenu>
            <PillButton
              size="sm"
              tone="ember"
              onClick={() => reminders.done(reminder)}
              aria-label={t('reminders.doneLabel', { title: titleOf(reminder) })}
            >
              {t('reminders.done')}
            </PillButton>
          </div>
        ))}
        {waiting.length > MAX_WAITING && (
          <p className="text-ink-2 px-1 text-[12px] tabular-nums">
            {t('reminders.waitingMore', { count: waiting.length - MAX_WAITING })}
          </p>
        )}
      </div>

      {next && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-label={t(open ? 'reminders.hideAll' : 'reminders.showAll')}
            onClick={() => setOpen((current) => !current)}
            className="text-ink-2 hover:text-ink flex min-w-0 items-center gap-1.5 text-left text-[12px] tabular-nums"
          >
            <Icon name="bell" size="sm" />
            <span className="min-w-0 flex-1 truncate">
              {t('reminders.nextShort', { title: titleOf(next), when: whenOf(next) })}
            </span>
            <span aria-hidden="true">{open ? '▴' : '▾'}</span>
          </button>
          {open && (
            <ul
              aria-label={t('reminders.listLabel')}
              className="bg-card border-line flex max-h-40 flex-col overflow-y-auto rounded-lg border"
            >
              {upcoming.map((reminder) => (
                <li
                  key={reminder.id}
                  className="group border-line flex items-center gap-2 border-b px-3 py-1.5 last:border-b-0"
                >
                  <Title
                    reminder={reminder}
                    text={titleOf(reminder)}
                    className="min-w-0 flex-1 truncate text-[13px]"
                    onOpenTodo={onOpenTodo}
                  />
                  <span className="text-ink-2 shrink-0 text-[12px] tabular-nums">
                    {whenOf(reminder)}
                  </span>
                  <IconButton
                    icon="close"
                    size="sm"
                    label={t('reminders.delete', { title: titleOf(reminder) })}
                    tip={t('reminders.deleteTip')}
                    revealOnHover
                    onClick={() => reminders.remove(reminder)}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {lastDeleted && (
        <ActionLine
          className=""
          actions={[{ label: t('reminders.undo'), onSelect: reminders.undoDelete }]}
        >
          {t('reminders.deleted', { title: titleOf(lastDeleted) })}
        </ActionLine>
      )}
    </section>
  );
}
