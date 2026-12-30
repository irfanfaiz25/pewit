import type { Calendar } from '@/features/calendar/useCalendar';
import type { HomeUsage } from '@/features/usage/homeUsage';
import type { MeetingPrayer } from '@/lib/ipc/calendar';
import type { Checkin, Reminder } from '@/lib/ipc/data';
import { prayersAhead } from '@/features/prayer/near';
import type { NowRow } from '@/lib/ipc/now';
import type { PrayerState } from '@/lib/ipc/prayer';

/**
 * The day line of Home (D-148), as pure rules: which hours it shows, what stands on it, and where each pin goes.
 * Times are minutes from local midnight.
 */

export type MomentKind = 'todo' | 'reminder' | 'meeting' | 'usage' | 'checkin' | 'prayer';

/** One thing that happens (or happened) at a time today. */
export interface Moment {
  key: string;
  kind: MomentKind;
  /** Minutes from midnight. */
  at: number;
  /** Empty for a prayer: its id is its name to translate. */
  title: string;
  /** What its action needs: the todo's, reminder's or event's id. */
  id: string;
  /** A meeting: when it ends (minutes), and whether it has a link that Join can open. */
  ends?: number;
  canJoin?: boolean;
  /** A meeting: the prayers that begin while it is on (D-178). */
  prayers?: readonly MeetingPrayer[];
  /** How much of the limit is used, for the moment it starts again. */
  percent?: number;
  /** A prayer: its time where the city is, which may be another clock than the line's. */
  time?: string;
}

const DAY = 24 * 60;

/** `HH:MM` as minutes from midnight, or null. */
export function minutesOf(time: string | null): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Minutes from the local midnight of `dayMs` to `atMs`, or null when it is another day. */
export function minutesOnDay(atMs: number, dayMs: number): number | null {
  const [at, day] = [new Date(atMs), new Date(dayMs)];
  if (at.toDateString() !== day.toDateString()) return null;
  return at.getHours() * 60 + at.getMinutes();
}

interface DayFacts {
  /** The local date (`YYYY-MM-DD`) and a moment (ms) in it. */
  today: string;
  nowMs: number;
  rows: readonly NowRow[];
  reminders: readonly Reminder[];
  calendar: Pick<Calendar, 'state' | 'events'>;
  checkins: readonly Checkin[];
  usage: HomeUsage | null;
  /** Prayer times; null while unknown. */
  prayer: PrayerState | null;
}

/** Everything of today that has a time, soonest first. */
export function momentsOf(facts: DayFacts): Moment[] {
  const { today, nowMs } = facts;
  const found: Moment[] = [];
  const add = (at: number | null, moment: Omit<Moment, 'at' | 'key'>) => {
    if (at !== null) found.push({ ...moment, at, key: `${moment.kind}-${moment.id}` });
  };
  const timed = new Set<string>();
  for (const row of facts.rows) {
    if (row.kind !== 'due_today' || !row.time) continue;
    timed.add(`${row.id}|${row.time}`);
    add(minutesOf(row.time), { kind: 'todo', id: row.id, title: row.title });
  }
  for (const reminder of facts.reminders) {
    if (reminder.state !== 'scheduled' || reminder.date !== today) continue;
    // The reminder of a todo at the todo's own time is the same moment: one pin.
    if (reminder.target && timed.has(`${reminder.target.id}|${reminder.time}`)) continue;
    add(minutesOf(reminder.time), { kind: 'reminder', id: reminder.id, title: reminder.title });
  }
  if (facts.calendar.state?.enabled && facts.calendar.state.access === 'granted') {
    for (const event of facts.calendar.events) {
      add(minutesOnDay(event.startMs, nowMs), {
        kind: 'meeting',
        id: event.id,
        title: event.title,
        ends: minutesOnDay(event.endMs, nowMs) ?? DAY,
        canJoin: event.canJoin,
        prayers: event.prayers,
      });
    }
  }
  for (const checkin of facts.checkins) {
    add(minutesOnDay(checkin.createdAt, nowMs), {
      kind: 'checkin',
      id: checkin.id,
      title: checkin.templateName,
    });
  }
  if (facts.usage?.resetsAt && facts.usage.resetsAt > nowMs) {
    add(minutesOnDay(facts.usage.resetsAt, nowMs), {
      kind: 'usage',
      id: 'five-hour',
      title: facts.usage.label ?? '',
      percent: facts.usage.percent ?? 0,
    });
  }
  if (facts.prayer?.prefs.onHome) {
    for (const { prayer, at, time } of prayersAhead(facts.prayer, nowMs)) {
      add(minutesOnDay(at, nowMs), { kind: 'prayer', id: prayer, title: '', time });
    }
  }
  return found.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

/** The hours the line shows, and how many minutes one tick is. */
export interface DayRange {
  /** Minutes from midnight, on an even hour. */
  from: number;
  to: number;
  step: 10 | 15 | 20;
}

const TWO_HOURS = 120;
const [WORK_FROM, WORK_TO] = [8 * 60, 20 * 60];

/** 08 to 20, made longer (by whole two hours) when now or a moment is outside it. */
export function dayRange(now: number, moments: readonly Moment[]): DayRange {
  const times = [now, ...moments.map((moment) => moment.at)];
  const from = Math.min(WORK_FROM, Math.floor(Math.min(...times) / TWO_HOURS) * TWO_HOURS);
  const to = Math.min(
    DAY,
    Math.max(WORK_TO, Math.ceil((Math.max(...times) + 1) / TWO_HOURS) * TWO_HOURS),
  );
  const hours = (to - from) / 60;
  return { from, to, step: hours <= 12 ? 10 : hours <= 18 ? 15 : 20 };
}

/** A meeting that starts within this many minutes leads Home. */
const SOON = 10;

/** Whether a moment is a meeting that is on now or about to start. */
export function isMeetingNow(moment: Moment, now: number): boolean {
  return moment.kind === 'meeting' && moment.at - now <= SOON && now < (moment.ends ?? moment.at);
}

/** The meeting that is on now or about to start, if any. */
export function meetingNow(moments: readonly Moment[], now: number): Moment | null {
  return moments.find((moment) => isMeetingNow(moment, now)) ?? null;
}

/** The next thing that happens after now, if any. */
export function nextMoment(moments: readonly Moment[], now: number): Moment | null {
  return moments.find((moment) => moment.at > now) ?? null;
}

/** The ticks of the line whose minute passes `keep`, as one path. Whole hours are taller. */
export function dayTicks(
  range: DayRange,
  xOf: (minutes: number) => number,
  keep: (minutes: number) => boolean,
): string {
  let path = '';
  for (let at = range.from; at <= range.to; at += range.step) {
    if (keep(at)) path += `M${Math.round(xOf(at) * 100) / 100} ${at % 60 === 0 ? '1V25' : '5V21'}`;
  }
  return path;
}

/** A place on the line: one moment, or a few that are too close to stand side by side. */
export interface Pin {
  moments: Moment[];
  /** Where it happens, in px. */
  at: number;
  /** Where its icon stands, in px: moved aside when it would cover another one or the bird. */
  x: number;
}

/** Moments closer than this (px) share a pin. */
const TOGETHER = 14;
/** The least distance (px) between two pins, and between a pin and the bird. */
export const PIN_GAP = 32;
export const BIRD_GAP = 40;
/** Half a pin: it never leaves the line. */
const EDGE = 14;

/** Shares moments out over pins and moves the pins apart, outwards from the bird at `nowX`. */
export function pinsOf(
  moments: readonly Moment[],
  xOf: (minutes: number) => number,
  nowX: number,
  width: number,
): Pin[] {
  const pins: Pin[] = [];
  for (const moment of moments) {
    const at = xOf(moment.at);
    const last = pins[pins.length - 1];
    if (last && at - last.at < TOGETHER) last.moments.push(moment);
    else pins.push({ moments: [moment], at, x: at });
  }
  const after = pins.filter((pin) => pin.at >= nowX);
  const before = pins.filter((pin) => pin.at < nowX).reverse();
  let edge = nowX + BIRD_GAP;
  for (const pin of after) {
    pin.x = Math.min(width - EDGE, Math.max(pin.at, edge));
    edge = pin.x + PIN_GAP;
  }
  edge = nowX - BIRD_GAP;
  for (const pin of before) {
    pin.x = Math.max(EDGE, Math.min(pin.at, edge));
    edge = pin.x - PIN_GAP;
  }
  return pins;
}
