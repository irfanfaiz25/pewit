import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { Popover } from '@/components/ui/Popover';
import type { SeriesRule } from '@/lib/ipc/data';
import { RepeatField } from '../repeat/RepeatField';
import {
  isRepeatComplete,
  repeatDraftOf,
  ruleOf,
  sameRule,
  type RepeatDraft,
} from '../repeat/repeatDraft';
import { chip } from './chip';

interface RepeatButtonProps {
  rule: SeriesRule | null;
  /** The due date of the todo, which a new repeat starts from. */
  date: string;
  today: string;
  /** `null` = does not repeat. */
  onChange: (rule: SeriesRule | null) => void;
}

/** How a todo repeats (D-072). */
export function RepeatButton({ rule, date, today, onChange }: RepeatButtonProps) {
  const { t } = useTranslation();
  const text = rule && t(`todos.repeat.kinds.${rule.kind}`);
  return (
    <Popover
      label={text ? t('todos.open.repeat.set', { how: text }) : t('todos.open.repeat.add')}
      className={chip(text ? 'set' : 'empty')}
      button={
        <>
          <Icon name="repeat" size="sm" className="shrink-0" />
          <span className="truncate">{text || t('todos.open.repeat.title')}</span>
        </>
      }
    >
      <RepeatChoices rule={rule} date={date} today={today} onChange={onChange} />
    </Popover>
  );
}

function RepeatChoices({ rule, date, today, onChange }: RepeatButtonProps) {
  // Its own while it is open: storing a rule moves the todo to its first day, which must not change what is being chosen.
  const [draft, setDraft] = useState<RepeatDraft>(() => repeatDraftOf(rule, date || today));
  return (
    <RepeatField
      draft={draft}
      today={today}
      onChange={(next) => {
        setDraft(next);
        if (isRepeatComplete(next) && !sameRule(ruleOf(next), rule)) onChange(ruleOf(next));
      }}
    />
  );
}
