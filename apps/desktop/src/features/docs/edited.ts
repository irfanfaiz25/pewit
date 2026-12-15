/** How long ago, as a short phrase in the language of the app ("2 hours ago", "yesterday"). */
export function ago(thenMs: number, nowMs: number, language: string): string {
  const seconds = Math.round((thenMs - nowMs) / 1000);
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  const minutes = Math.round(seconds / 60);
  const hours = Math.round(seconds / 3600);
  const days = Math.round(seconds / 86_400);
  if (Math.abs(seconds) < 45) return formatter.format(0, 'second');
  if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
  if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');
  if (Math.abs(days) < 7) return formatter.format(days, 'day');
  // A week or more: the date, not "3 weeks ago".
  return new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(thenMs));
}
