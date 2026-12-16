import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import type { RepeatKind } from '@/lib/ipc/data';
import { REPEATS, newDraft, withRepeat, type ReminderDraft } from './draft';
import { WeekdayPicker } from './WeekdayPicker';
import type { LocalNow } from '@/features/todos/due';

interface ReminderFieldProps {
  /** `null` = no reminder. */
  draft: ReminderDraft | null;
  onChange: (draft: ReminderDraft | null) => void;
  now: LocalNow;
  /** The due date and time of the todo, which a new reminder starts from. */
  due?: { date: string | null; time: string | null };
  /** For Escape and Cmd+Enter of the form this field sits in. */
  onKeyDown?: (event: KeyboardEvent) => void;
}

const FIELD =
  'bg-sunken text-ink border-line focus-visible:border-clay h-7 rounded-md border px-2 text-[12px] outline-none';

/** Adds, changes or removes the reminder of a todo or note: a date, a time and a repeat. */
export function ReminderField({ draft, onChange, now, due, onKeyDown }: ReminderFieldProps) {
  const { t } = useTranslation();

  if (!draft) {
    return (
      <button
        type="button"
        onClick={() => onChange(newDraft(now, due))}
        className="text-ink-2 hover:text-ink flex w-fit items-center gap-1.5 text-[12px]"
      >
        <Icon name="bell" size="sm" />
        {t('reminders.field.add')}
      </button>
    );
  }

  const set = (patch: Partial<ReminderDraft>) => onChange({ ...draft, ...patch });

  return (
    <div role="group" aria-label={t('reminders.field.label')} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="bell" size="sm" className="text-clay-text h-3.5 w-3.5" />
        <input
          type="date"
          value={draft.date}
          onChange={(event) => set({ date: event.target.value })}
          onKeyDown={onKeyDown}
          aria-label={t('reminders.field.date')}
          className={FIELD}
        />
        <input
          type="time"
          value={draft.time}
          onChange={(event) => set({ time: event.target.value })}
          onKeyDown={onKeyDown}
          aria-label={t('reminders.field.time')}
          className={FIELD}
        />
        <select
          value={draft.repeat}
          onChange={(event) => onChange(withRepeat(draft, event.target.value as RepeatKind))}
          onKeyDown={onKeyDown}
          aria-label={t('reminders.field.repeat')}
          className={FIELD}
        >
          {REPEATS.map((repeat) => (
            <option key={repeat} value={repeat}>
              {t(`reminders.repeat.${repeat}`)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="text-ink-2 hover:text-ink text-[12px]"
        >
          {t('reminders.field.remove')}
        </button>
      </div>
      {draft.repeat === 'weekly' && (
        <WeekdayPicker
          days={draft.repeatDays}
          onChange={(repeatDays) => set({ repeatDays })}
          label={t('reminders.field.days')}
        />
      )}
    </div>
  );
}
