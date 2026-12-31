import { useEffect, useState } from 'react';
import type { DataApi } from '@/lib/ipc/data';

export type DayWord = 'today' | 'tomorrow' | 'nextMonday' | 'inAWeek';

/** What a person would type in the quick add for each word: the same function answers, so the two never disagree. */
const TYPED: Record<DayWord, string> = {
  today: 'x today',
  tomorrow: 'x tomorrow',
  nextMonday: 'x next week',
  inAWeek: 'x in 7 days',
};
export const DAY_WORDS = Object.keys(TYPED) as DayWord[];

/** The day each word stands for (`YYYY-MM-DD`), asked again when it becomes another day. */
export function useDayChoices(
  api: Pick<DataApi, 'todosParse'>,
  today: string,
): Partial<Record<DayWord, string>> {
  const [days, setDays] = useState<Partial<Record<DayWord, string>>>({});
  useEffect(() => {
    let live = true;
    Promise.all(
      DAY_WORDS.map(async (word) => [word, (await api.todosParse(TYPED[word])).dueDate] as const),
    )
      .then((found) => {
        if (live) setDays(Object.fromEntries(found.filter(([, date]) => date !== null)));
      })
      .catch(() => {
        // Without the words the date can still be typed.
      });
    return () => {
      live = false;
    };
  }, [api, today]);
  return days;
}
