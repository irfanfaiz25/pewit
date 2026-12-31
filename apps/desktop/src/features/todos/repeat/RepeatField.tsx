import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Choice } from '@/components/ui/Popover';
import { WeekdayPicker } from '@/features/reminders/WeekdayPicker';
import { DatesCalendar } from './DatesCalendar';
import {
  MAX_COUNT,
  REPEAT_KINDS,
  isRepeatComplete,
  parseMonthDays,
  type RepeatDraft,
} from './repeatDraft';

interface RepeatFieldProps {
  draft: RepeatDraft;
  onChange: (draft: RepeatDraft) => void;
  /** `YYYY-MM-DD`; chosen dates cannot be in the past. */
  today: string;
}

const FIELD =
  'bg-sunken text-ink border-line focus-visible:border-clay h-7 rounded-md border px-2 text-[12px] outline-none';

/**
 * How a todo repeats (D-072): not, every week on chosen days, every month on chosen days, or on chosen dates (a small
 * calendar); weekly and monthly may end on a date or after a number of times.
 */
export function RepeatField({ draft, onChange, today }: RepeatFieldProps) {
  const { t } = useTranslation();
  const [monthText, setMonthText] = useState(() => draft.monthDays.join(', '));
  const set = (patch: Partial<RepeatDraft>) => onChange({ ...draft, ...patch });
  const ruled = draft.kind === 'weekly' || draft.kind === 'monthly';

  return (
    <>
      {REPEAT_KINDS.map((kind) => (
        <Choice
          key={kind}
          label={t(`todos.repeat.kinds.${kind}`)}
          chosen={draft.kind === kind}
          onSelect={() => set({ kind })}
        />
      ))}
      {draft.kind !== 'none' && (
        <div className="flex flex-col gap-2 px-2.5 pt-1.5 pb-1">
          {draft.kind === 'monthly' && (
            <label className="text-ink-2 flex items-center justify-between gap-2 text-[12px]">
              {t('todos.repeat.monthDays')}
              <input
                value={monthText}
                onChange={(event) => {
                  setMonthText(event.target.value);
                  set({ monthDays: parseMonthDays(event.target.value) });
                }}
                inputMode="numeric"
                placeholder={t('todos.repeat.monthDaysPlaceholder')}
                className={`${FIELD} w-20`}
              />
            </label>
          )}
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
                    aria-label={t('todos.repeat.endAfter')}
                    className={`${FIELD} w-16`}
                  />
                  {t('todos.repeat.times', { count: draft.endAfter })}
                </label>
              )}
            </div>
          )}
          {!isRepeatComplete(draft) && (
            <p role="status" className="text-ink-2 text-[12px]">
              {t('todos.repeat.unfinished')}
            </p>
          )}
        </div>
      )}
    </>
  );
}
