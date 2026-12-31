import type { ArcRange } from '@/components/ui/ticks/arc';
import type { Prayer, PrayerState, PrayerTimes, PrayerZone, TimeName } from '@/lib/ipc/prayer';

/** The five prayers in the order of the day. */
export const PRAYERS: readonly Prayer[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];

/** What this prayer of today is called: Dzuhur is Jumat on a Friday, for who wants that. */
export function nameToday(prayer: Prayer, { jumat }: Pick<PrayerState, 'jumat'>): TimeName {
  return prayer === 'dzuhur' && jumat ? 'jumat' : prayer;
}

/** The chosen prayers with this one added or taken out, in the order of the day. */
export function toggled(chosen: readonly Prayer[], prayer: Prayer): Prayer[] {
  return PRAYERS.filter((one) => (one === prayer) !== chosen.includes(one));
}

const MINUTE = 60_000;
/** Minutes ahead of UTC. Indonesia has no summer time. */
const OFFSET: Record<PrayerZone, number> = { WIB: 420, WITA: 480, WIT: 540 };
/** How much of the arc is before Subuh and after Isya. */
const EDGE = 20;

/** Minutes from midnight as a clock shows them. */
export function hm(minutes: number): string {
  const text = (part: number) => String(part).padStart(2, '0');
  return `${text(Math.floor(minutes / 60))}:${text(minutes % 60)}`;
}

/** Minutes since midnight where the city is. */
export function minuteThere(now: number, zone: PrayerZone): number {
  return Math.floor(now / MINUTE + OFFSET[zone]) % 1440;
}

/** The day (`YYYY-MM-DD`) where the city is. */
export function dateThere(now: number, zone: PrayerZone): string {
  return new Date(now + OFFSET[zone] * MINUTE).toISOString().slice(0, 10);
}

/** The instant at which a clock in the city shows these minutes on that day. */
export function instantThere(date: string, minutes: number, zone: PrayerZone): number {
  return Date.parse(`${date}T00:00:00Z`) + (minutes - OFFSET[zone]) * MINUTE;
}

/** Whether this Mac shows another time than the city, so the city's zone is worth saying. */
export function isElsewhere(now: number, zone: PrayerZone): boolean {
  return -new Date(now).getTimezoneOffset() !== OFFSET[zone];
}

/** Whole minutes until an instant, rounded up: at 15:24:30 a prayer at 15:25 is a minute away, not none. */
export function minutesUntil(at: number, now: number): number {
  return Math.max(0, Math.ceil((at - now) / MINUTE));
}

/** The hours of the arc: from a little before Subuh to a little after Isya. */
export function arcRange(times: PrayerTimes): ArcRange {
  return { from: times.subuh - EDGE, to: times.isya + EDGE, step: 10 };
}

/** The key of how long it is still, and its numbers. */
export function leftText(minutes: number): { key: string; values: { h: number; m: number } } {
  const values = { h: Math.floor(minutes / 60), m: minutes % 60 };
  if (values.h === 0) return { key: 'prayer.left.minutes', values };
  return { key: values.m === 0 ? 'prayer.left.hours' : 'prayer.left.both', values };
}

/** The day this many days after another one, both `YYYY-MM-DD`. */
export function daysAfter(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 1440 * MINUTE)
    .toISOString()
    .slice(0, 10);
}

/** A day as a person names it, "Monday, February 8". At noon UTC, so it is the same day everywhere. */
export function dayName(date: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
}
