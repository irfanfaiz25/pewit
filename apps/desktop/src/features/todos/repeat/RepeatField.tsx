import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { WeekdayPicker } from '@/features/reminders/WeekdayPicker';
import { DatesCalendar } from './DatesCalendar';
import { MAX_COUNT, REPEAT_KINDS, parseMonthDays, type RepeatDraft } from './repeatDraft';

interface RepeatFieldProps {
  draft: RepeatDraft;
  onChange: (draft: RepeatDraft) => void;
  /** `YYYY-MM-DD`; chosen dates cannot be in the past. */
  today: string;
  /** For Escape and Cmd+Enter of the form this field sits in. */
  onKeyDown?: (event: KeyboardEvent) => void;
}

const FIELD =
  'bg-sunken text-ink border-line focus-visible:border-clay h-7 rounded-md border px-2 text-[12px] outline-none';

/**
 * The Repeat row of the todo editor (D-072): does not repeat, every week on chosen days, every
 * month on chosen days, or on chosen dates (a small calendar); weekly and monthly may end on a
 * date or after a number of times.
 */
export function RepeatField({ draft, onChange, today, onKeyDown }: RepeatFieldProps) {
  const { t } = useTranslation();
  const [monthText, setMonthText] = useState(() => draft.monthDays.join(', '));
  const set = (patch: Partial<RepeatDraft>) => onChange({ ...draft, ...patch });
  const ruled = draft.kind === 'weekly' || draft.kind === 'monthly';

  return (
    <div role="group" aria-label={t('todos.repeat.label')} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Icon
          name="repeat"
          size="sm"
          className={`h-3.5 w-3.5 ${draft.kind === 'none' ? 'text-ink-3' : 'text-clay-text'}`}
        />
        <select
          value={draft.kind}
          onChange={(event) => set({ kind: event.target.value as RepeatDraft['kind'] })}
          onKeyDown={onKeyDown}
          aria-label={t('todos.repeat.label')}
          className={FIELD}
        >
          {REPEAT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`todos.repeat.kinds.${kind}`)}
            </option>
          ))}
        </select>
        {draft.kind === 'monthly' && (
          <input
            value={monthText}
            onChange={(event) => {
              setMonthText(event.target.value);
              set({ monthDays: parseMonthDays(event.target.value) });
            }}
            onKeyDown={onKeyDown}
            inputMode="numeric"
            aria-label={t('todos.repeat.monthDays')}
            placeholder={t('todos.repeat.monthDaysPlaceholder')}
            className={`${FIELD} w-28`}
          />
        )}
      </div>

      {draft.kind === 'weekly' && (
        <WeekdayPicker
          days={draft.weekDays}
          onChange={(weekDays) => set({ weekDays })}
          label={t('todos.repeat.weekDays')}
        />
      )}
      {draft.kind === 'dates' && (
        <DatesCalendar dates={draft.dates} onChange={(dates) => set({ dates })} today={today} />
      )}

      {ruled && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={draft.end}
            onChange={(event) => set({ end: event.target.value as RepeatDraft['end'] })}
            onKeyDown={onKeyDown}
            aria-label={t('todos.repeat.end')}
            className={FIELD}
          >
            {(['never', 'on', 'after'] as const).map((end) => (
              <option key={end} value={end}>
                {t(`todos.repeat.ends.${end}`)}
              </option>
            ))}
          </select>
          {draft.end === 'on' && (
            <input
              type="date"
              value={draft.endOn}
              min={draft.start}
              onChange={(event) => set({ endOn: event.target.value })}
              onKeyDown={onKeyDown}
              aria-label={t('todos.repeat.endOn')}
              className={FIELD}
            />
          )}
          {draft.end === 'after' && (
            <label className="text-ink-2 flex items-center gap-1.5 text-[12px]">
              <input
                type="number"
                min={1}
                max={MAX_COUNT}
                value={draft.endAfter}
                onChange={(event) => set({ endAfter: Number(event.target.value) })}
                onKeyDown={onKeyDown}
                aria-label={t('todos.repeat.endAfter')}
                className={`${FIELD} w-16`}
              />
              {t('todos.repeat.times', { count: draft.endAfter })}
            </label>
          )}
        </div>
      )}
    </div>
  );
}
