import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { Reminder, SnoozePreset } from '@/lib/ipc/data';
import { formatDue, type LocalNow } from '@/features/todos/due';
import type { RemindersState } from './useReminders';

const PRESETS: readonly SnoozePreset[] = ['ten_minutes', 'one_hour', 'tomorrow'];
/** More waiting reminders than this are summarised, so the bar never takes over the panel. */
const MAX_WAITING = 2;

interface RemindersBarProps {
  reminders: RemindersState;
  now: LocalNow;
  /** The panel is filled by a picture (the music): only what fired shows, on solid ground above it. */
  overArt?: boolean;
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
export function RemindersBar({ reminders, now, overArt = false }: RemindersBarProps) {
  const { t } = useTranslation();
  const titleOf = useTitle();
  const whenOf = useWhen(now);
  const [open, setOpen] = useState(false);
  const { waiting, lastDeleted } = reminders;
  const next = overArt ? null : reminders.next;
  const shown = waiting.slice(0, MAX_WAITING);
  const upcoming = reminders.reminders.filter((item) => item.state === 'scheduled');

  if (waiting.length === 0 && !next && !lastDeleted) return null;

  return (
    <section
      aria-label={t('reminders.title')}
      className={`mb-2 flex shrink-0 flex-col gap-1.5 ${overArt ? 'relative z-10' : ''}`}
    >
      <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
        {shown.map((reminder) => (
          <div key={reminder.id} className={overArt ? 'bg-raised rounded-lg' : undefined}>
            <div className="bg-clay-soft border-line flex items-center gap-2 rounded-lg border px-3 py-2">
              <Icon name="bell" className="text-clay-text h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                {t('reminders.waiting', { title: titleOf(reminder) })}
              </span>
              <DropdownMenu
                label={t('reminders.snoozeLabel', { title: titleOf(reminder) })}
                items={PRESETS.map((preset) => ({
                  key: preset,
                  label: t(`reminders.presets.${preset}`),
                  onSelect: () => reminders.snooze(reminder, preset),
                }))}
                className="text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] font-medium"
              >
                {t('reminders.snooze')} <span aria-hidden="true">▾</span>
              </DropdownMenu>
              <button
                type="button"
                onClick={() => reminders.done(reminder)}
                aria-label={t('reminders.doneLabel', { title: titleOf(reminder) })}
                className="text-clay-text h-7 shrink-0 rounded-md px-2 text-[12px] font-semibold"
              >
                {t('reminders.done')}
              </button>
            </div>
          </div>
        ))}
        {waiting.length > MAX_WAITING && (
          <p className="text-ink-2 px-1 font-mono text-[11px]">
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
            className="text-ink-2 hover:text-ink flex min-w-0 items-center gap-1.5 px-1 text-left font-mono text-[11px]"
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
                  <span className="min-w-0 flex-1 truncate text-[13px]">{titleOf(reminder)}</span>
                  <span className="text-ink-2 shrink-0 font-mono text-[11px]">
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
        <div
          role="status"
          className="bg-sunken text-ink-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">
            {t('reminders.deleted', { title: titleOf(lastDeleted) })}
          </span>
          <button
            type="button"
            onClick={reminders.undoDelete}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('reminders.undo')}
          </button>
        </div>
      )}
    </section>
  );
}
