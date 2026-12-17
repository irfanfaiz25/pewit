const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** How long a link has left, as a translation key and a count ("ends in 6 days"). */
export type EndsIn =
  { key: 'endsInDays' | 'endsInHours'; count: number } | { key: 'endsSoon' } | { key: 'ended' };

/** Whole days while there is a day or more left, then hours, then "soon"; rounded up so it is never early. */
export function endsIn(expiresAt: number, nowMs: number): EndsIn {
  const left = expiresAt - nowMs;
  if (left <= 0) return { key: 'ended' };
  if (left >= DAY_MS) return { key: 'endsInDays', count: Math.ceil(left / DAY_MS) };
  if (left > HOUR_MS) return { key: 'endsInHours', count: Math.ceil(left / HOUR_MS) };
  return { key: 'endsSoon' };
}

/** "Dec 24", in the language shown. */
export function endDate(expiresAt: number, language: string): string {
  return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' }).format(
    new Date(expiresAt),
  );
}
