import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { Choice, Popover, PopoverLine, usePopoverClose } from '@/components/ui/Popover';
import type { DataApi } from '@/lib/ipc/data';
import { dayHint, formatDue, type LocalNow } from '../due';
import { chip } from './chip';
import { DAY_WORDS, useDayChoices, type DayWord } from './dayChoices';
import type { TodoDue } from './snapshot';
import { WhenField } from './WhenFields';

interface DueButtonProps {
  api: Pick<DataApi, 'todosParse'>;
  due: TodoDue;
  now: LocalNow;
  /** The todo is done: a date that has passed is not late any more. */
  done: boolean;
  onChange: (due: TodoDue) => void;
}

/** When a todo is due: the usual days by their names, any date, a time. */
export function DueButton({ api, due, now, done, onChange }: DueButtonProps) {
  const { t, i18n } = useTranslation();
  // Asked before the box opens, so the first of them has the focus then.
  const days = useDayChoices(api, now.date);
  const label = formatDue(due.date || null, due.time || null, now, i18n.language);
  const late = label?.overdue && !done;
  return (
    <Popover
      label={
        label
          ? t(late ? 'todos.open.date.late' : 'todos.open.date.set', { when: label.text })
          : t('todos.open.date.add')
      }
      className={chip(label && !done ? 'due' : label ? 'set' : 'empty')}
      button={
        <>
          <Icon name="calendar" size="sm" className="shrink-0" />
          <span className="truncate">{label ? label.text : t('todos.open.date.title')}</span>
        </>
      }
    >
      <DueChoices days={days} due={due} now={now} onChange={onChange} />
    </Popover>
  );
}

interface DueChoicesProps extends Pick<DueButtonProps, 'due' | 'now' | 'onChange'> {
  days: Partial<Record<DayWord, string>>;
}

function DueChoices({ days, due, now, onChange }: DueChoicesProps) {
  const { t, i18n } = useTranslation();
  const close = usePopoverClose();
  const onPick = (next: TodoDue) => {
    onChange(next);
    close();
  };
  return (
    <>
      {DAY_WORDS.map((word) => {
        const date = days[word];
        return (
          <Choice
            key={word}
            label={t(`todos.open.date.${word}`)}
            hint={date && dayHint(date, now, i18n.language)}
            chosen={date !== undefined && date === due.date}
            disabled={date === undefined}
            onSelect={() => date && onPick({ ...due, date })}
          />
        );
      })}
      <PopoverLine />
      <WhenField
        kind="date"
        label={t('todos.open.date.title')}
        name={t('todos.edit.date')}
        value={due.date}
        onChange={(date) => onChange({ ...due, date })}
      />
      <WhenField
        kind="time"
        label={t('todos.open.date.time')}
        name={t('todos.edit.time')}
        value={due.time}
        disabled={!due.date}
        onChange={(time) => onChange({ ...due, time })}
      />
      {due.date && (
        <>
          <PopoverLine />
          <Choice
            label={t('todos.open.date.none')}
            onSelect={() => onPick({ date: '', time: '' })}
          />
        </>
      )}
    </>
  );
}
