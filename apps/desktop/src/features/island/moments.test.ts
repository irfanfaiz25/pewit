import { describe, expect, it } from 'vitest';
import { aPrayerState, inBandung, PREFS } from '@/test/prayer';
import type { Checkin, Reminder } from '@/lib/ipc/data';
import type { NowRow } from '@/lib/ipc/now';
import {
  BIRD_GAP,
  dayRange,
  dayTicks,
  meetingNow,
  minutesOf,
  minutesOnDay,
  momentsOf,
  nextMoment,
  PIN_GAP,
  pinsOf,
  type Moment,
} from './moments';

const NOW = new Date(2026, 11, 24, 14, 10).getTime();
const at = (hour: number, minute = 0) => new Date(2026, 11, 24, hour, minute).getTime();
const row = (patch: Partial<NowRow>): NowRow => ({
  kind: 'due_today',
  id: 'a',
  title: 'Review',
  spaceId: 'work',
  date: '2026-12-24',
  time: '17:00',
  agent: null,
  count: null,
  ...patch,
});
const reminder = (patch: Partial<Reminder>): Reminder => ({
  id: 'r',
  target: null,
  title: 'Stretch',
  spaceId: null,
  date: '2026-12-24',
  time: '18:30',
  repeat: 'none',
  repeatDays: 0,
  dueAt: at(18, 30),
  state: 'scheduled',
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});
const none = {
  today: '2026-12-24',
  nowMs: NOW,
  rows: [],
  reminders: [],
  calendar: { state: null, events: [] },
  checkins: [],
  usage: null,
  prayer: null,
};
const moment = (minutes: number, id = String(minutes)): Moment => ({
  key: id,
  kind: 'todo',
  id,
  title: id,
  at: minutes,
});

describe('minutes', () => {
  it('reads a clock time, and only on the same day', () => {
    expect(minutesOf('09:05')).toBe(545);
    expect(minutesOf(null)).toBeNull();
    expect(minutesOf('soon')).toBeNull();
    expect(minutesOnDay(at(9, 5), NOW)).toBe(545);
    expect(minutesOnDay(NOW + 24 * 3_600_000, NOW)).toBeNull();
  });
});

describe('momentsOf', () => {
  it('gathers what has a time today, in order', () => {
    const found = momentsOf({
      ...none,
      rows: [row({}), row({ id: 'b', time: null }), row({ id: 'c', kind: 'overdue' })],
      reminders: [
        reminder({}),
        reminder({ id: 'tomorrow', date: '2026-12-25' }),
        reminder({ id: 'fired', state: 'notified' }),
      ],
      calendar: {
        state: { enabled: true, access: 'granted' },
        events: [
          { id: 'm', title: 'Sync', startMs: at(15), endMs: at(16), canJoin: true, prayers: [] },
        ],
      },
      checkins: [{ id: 'k', templateName: 'Stand-up', createdAt: at(9) } as Checkin],
      usage: {
        percent: 62,
        week: 38,
        label: 'Claude',
        account: null,
        level: 'ok',
        resetsAt: at(15, 45),
        resetsIn: 95 * 60_000,
        clock: null,
        weekClock: null,
        usedFiveHour: 1,
      },
    });
    expect(found.map((item) => [item.kind, item.at])).toEqual([
      ['checkin', 540],
      ['meeting', 900],
      ['usage', 945],
      ['todo', 1020],
      ['reminder', 1110],
    ]);
  });

  it("shows a todo and its own reminder at the todo's time once", () => {
    const found = momentsOf({
      ...none,
      rows: [row({})],
      reminders: [
        reminder({ target: { kind: 'todo', id: 'a' }, time: '17:00' }),
        reminder({ id: 'early', target: { kind: 'todo', id: 'a' }, time: '16:30' }),
      ],
    });
    expect(found.map((item) => item.kind)).toEqual(['reminder', 'todo']);
  });

  it('leaves the calendar out while it is off', () => {
    const events = [
      { id: 'm', title: 'Sync', startMs: at(15), endMs: at(16), canJoin: true, prayers: [] },
    ];
    expect(momentsOf({ ...none, calendar: { state: null, events } })).toEqual([]);
  });
});

describe('prayers on the line', () => {
  const day = (time: string) =>
    momentsOf({ ...none, today: '2026-12-27', nowMs: inBandung(time), prayer: aPrayerState() });

  it('has a pin for each one still to come, and none when Home should not show them', () => {
    const found = day('14:00');
    // On a Mac far from Indonesia some are on another day of its own: at 14:00 in Bandung it is 23:00 in Los Angeles.
    const here = new Date(inBandung('14:00')).getDate() === new Date(inBandung('15:20')).getDate();
    if (!here) return expect(found).toEqual([]);
    expect(found.every((item) => item.kind === 'prayer' && item.title === '')).toBe(true);
    expect(found[0]).toMatchObject({ key: 'prayer-ashar', id: 'ashar' });
    expect(found[0]?.time).toMatch(/^15:20/);
    expect(day('18:14').map((item) => item.id)).not.toContain('maghrib');
    const hidden = aPrayerState({ prefs: { ...PREFS, onHome: false } });
    expect(momentsOf({ ...none, nowMs: inBandung('14:00'), prayer: hidden })).toEqual([]);
  });
});

describe('dayRange', () => {
  it('is the working day while everything fits in it', () => {
    expect(dayRange(850, [moment(540)])).toEqual({ from: 480, to: 1200, step: 10 });
  });

  it('grows by whole two hours for an early morning or a late evening', () => {
    expect(dayRange(6 * 60 + 5, [])).toEqual({ from: 360, to: 1200, step: 15 });
    expect(dayRange(20 * 60, [])).toEqual({ from: 480, to: 1320, step: 15 });
    expect(dayRange(23 * 60 + 59, [moment(30)])).toEqual({ from: 0, to: 1440, step: 20 });
  });
});

describe('pinsOf', () => {
  const x = (minutes: number) => minutes;
  const places = (list: number[], nowX = 300) =>
    pinsOf(
      list.map((minutes) => moment(minutes)),
      x,
      nowX,
      600,
    );

  it('leaves pins with room where they are', () => {
    expect(places([100, 200, 450]).map((pin) => pin.x)).toEqual([100, 200, 450]);
  });

  it('puts moments of nearly the same time on one pin', () => {
    const [pin, ...rest] = places([450, 455, 460]);
    expect(rest).toEqual([]);
    expect(pin?.moments).toHaveLength(3);
  });

  it('moves pins off the bird and off each other, never over the edge', () => {
    const pins = places([290, 310, 330, 590]);
    expect(pins.map((pin) => pin.x)).toEqual([
      300 - BIRD_GAP,
      300 + BIRD_GAP,
      300 + BIRD_GAP + PIN_GAP,
      586,
    ]);
    // It still knows when it happens.
    expect(pins.map((pin) => pin.at)).toEqual([290, 310, 330, 590]);
  });
});

describe('what is on now', () => {
  const meeting = { ...moment(900, 'm'), kind: 'meeting' as const, ends: 960 };

  it('is a meeting from ten minutes before it starts until it ends', () => {
    expect(meetingNow([meeting], 889)).toBeNull();
    expect(meetingNow([meeting], 890)).toBe(meeting);
    expect(meetingNow([meeting], 959)).toBe(meeting);
    expect(meetingNow([meeting], 960)).toBeNull();
    expect(meetingNow([moment(900)], 895)).toBeNull();
  });

  it('knows what comes next', () => {
    expect(nextMoment([moment(540), meeting], 600)).toBe(meeting);
    expect(nextMoment([moment(540)], 540)).toBeNull();
  });
});

describe('dayTicks', () => {
  it('draws the kept ticks, whole hours taller', () => {
    const range = { from: 480, to: 1200, step: 10 as const };
    const all = dayTicks(
      range,
      (minutes) => minutes,
      () => true,
    );
    expect(all.match(/M/g)).toHaveLength(73);
    expect(all.match(/1V25/g)).toHaveLength(13);
    expect(
      dayTicks(
        range,
        (minutes) => minutes,
        (minutes) => minutes <= 490,
      ),
    ).toBe('M480 1V25M490 5V21');
  });
});
