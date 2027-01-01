import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { Choice, Popover, PopoverLine, usePopoverClose } from '@/components/ui/Popover';
import { reminderChoices } from '@/features/reminders/choices';
import {
  REPEATS,
  draftOf,
  isComplete,
  newDraft,
  sameDraft,
  withRepeat,
  type ReminderDraft,
} from '@/features/reminders/draft';
import { WeekdayPicker } from '@/features/reminders/WeekdayPicker';
import type { Reminder, RepeatKind } from '@/lib/ipc/data';
import { formatDue, type LocalNow } from '../due';
import { chip } from './chip';
import type { TodoDue } from './snapshot';
import { WhenField } from './WhenFields';

interface ReminderButtonProps {
  reminder: Reminder | null;
  due: TodoDue;
  now: LocalNow;
  /** `null` = no reminder. */
  onChange: (draft: ReminderDraft | null) => void;
}

/** When a todo reminds: by its own time and what lies before it, or at any other. */
export function ReminderButton({ reminder, due, now, onChange }: ReminderButtonProps) {
  const { t, i18n } = useTranslation();
  const named =
    reminder &&
    reminderChoices(due, now).find(
      ({ date, time }) => date === reminder.date && time === reminder.time,
    );
  const when = named
    ? t(`todos.open.reminder.${named.word}`)
    : reminder && formatDue(reminder.date, reminder.time, now, i18n.language)?.text;
  const text =
    when && reminder && reminder.repeat !== 'none'
      ? `${when} · ${t(`reminders.repeat.${reminder.repeat}`)}`
      : when;
  return (
    <Popover
      label={text ? t('todos.open.reminder.set', { when: text }) : t('todos.open.reminder.add')}
      className={chip(text ? 'set' : 'empty')}
      button={
        <>
          <Icon name="bell" size="sm" className="shrink-0" />
          <span className="truncate">{text || t('todos.open.reminder.title')}</span>
        </>
      }
    >
      <ReminderChoices reminder={reminder} due={due} now={now} onChange={onChange} />
    </Popover>
  );
}

function ReminderChoices({ reminder, due, now, onChange }: ReminderButtonProps) {
  const { t, i18n } = useTranslation();
  const close = usePopoverClose();
  const onPick = (next: ReminderDraft | null) => {
    onChange(next);
    close();
  };
  /** What is being chosen, also while it misses something and is not stored. */
  const [draft, setDraft] = useState<ReminderDraft | null>(reminder && draftOf(reminder));
  const [stored, setStored] = useState(reminder);
  if (reminder !== stored) {
    setStored(reminder);
    // Changed by a new due time, or somewhere else.
    if (!draft || isComplete(draft)) setDraft(reminder && draftOf(reminder));
  }
  const base =
    draft ?? newDraft(now, due.date ? { date: due.date, time: due.time || null } : undefined);
  const set = (next: ReminderDraft) => {
    setDraft(next);
    if (isComplete(next) && !(reminder && sameDraft(draftOf(reminder), next))) onChange(next);
  };
  const choices = reminderChoices(due, now);
  return (
    <>
      {choices.map(({ word, date, time, past }) => (
        <Choice
          key={word}
          label={t(`todos.open.reminder.${word}`)}
          hint={formatDue(date, time, now, i18n.language)?.text}
          chosen={draft?.date === date && draft.time === time}
          disabled={past}
          onSelect={() => onPick({ ...base, date, time })}
        />
      ))}
      {choices.length > 0 && <PopoverLine />}
      {!draft && <Choice label={t('todos.open.reminder.own')} onSelect={() => set(base)} />}
      {draft && (
        <>
          <WhenField
            kind="date"
            label={t('todos.open.date.title')}
            name={t('reminders.field.date')}
            value={draft.date}
            onChange={(date) => set({ ...draft, date })}
          />
          <WhenField
            kind="time"
            label={t('todos.open.date.time')}
            name={t('reminders.field.time')}
            value={draft.time}
            onChange={(time) => set({ ...draft, time })}
          />
          <label className="flex min-h-9 shrink-0 items-center justify-between gap-3 px-2.5 text-[13px]">
            {t('reminders.field.repeat')}
            <select
              value={draft.repeat}
              onChange={(event) => set(withRepeat(draft, event.target.value as RepeatKind))}
              className="bg-sunken text-ink border-line focus-visible:border-clay h-7 min-w-0 rounded-md border px-2 text-[12px] outline-none"
            >
              {REPEATS.map((repeat) => (
                <option key={repeat} value={repeat}>
                  {t(`reminders.repeat.${repeat}`)}
                </option>
              ))}
            </select>
          </label>
          {draft.repeat === 'weekly' && (
            <div className="px-2.5 py-1">
              <WeekdayPicker
                days={draft.repeatDays}
                onChange={(repeatDays) => set({ ...draft, repeatDays })}
                label={t('reminders.field.days')}
              />
            </div>
          )}
          {!isComplete(draft) && (
            <p role="status" className="text-ink-2 px-2.5 py-1 text-[12px]">
              {t('todos.open.reminder.unfinished')}
            </p>
          )}
          <PopoverLine />
          <Choice label={t('todos.open.reminder.none')} onSelect={() => onPick(null)} />
        </>
      )}
    </>
  );
}
