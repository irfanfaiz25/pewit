import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import type { IslandMessage } from '@/lib/ipc/island';
import type { PrayerAsk, PrayerState } from '@/lib/ipc/prayer';
import { aPrayerState, ASHAR, inBandung, OFF, PREFS } from '@/test/prayer';
import { isPast, nearPrayer, prayersAhead } from './near';
import { event } from '@/features/calendar/fixtures';
import { renewAsk, renewMeeting, renewPrayer } from './renew';

const names = (now: number, state = aPrayerState()) =>
  prayersAhead(state, now).map((one) => one.prayer);

describe('prayers ahead', () => {
  it('are those of today that did not begin, and the first of tomorrow', () => {
    expect(names(inBandung('14:00'))).toEqual(['ashar', 'maghrib', 'isya']);
    // Its own minute has come: it has begun.
    expect(names(inBandung('15:20'))).toEqual(['maghrib', 'isya']);
    const evening = aPrayerState({
      next: { prayer: 'subuh', at: inBandung('04:13', '2026-12-28'), estimate: false },
    });
    expect(names(inBandung('20:00'), evening)).toEqual(['subuh']);
    expect(names(inBandung('14:00'), OFF)).toEqual([]);
    expect(prayersAhead(null, 0)).toEqual([]);
  });

  it('are instants, whatever this Mac shows, with the time of the city', () => {
    const [first] = prayersAhead(aPrayerState(), inBandung('14:00'));
    expect(first?.at).toBe(inBandung('15:20'));
    expect(first?.time).toMatch(/^15:20( WIB)?$/);
  });
});

describe('the prayer in the closed notch', () => {
  it('is there for the last ten minutes only, if wanted', () => {
    const near = (time: string, state = aPrayerState()) => nearPrayer(state, inBandung(time));
    expect(near('15:09')).toBeNull();
    expect(near('15:10')).toMatchObject({ prayer: 'ashar', minutes: 10 });
    expect(near('15:19')).toMatchObject({ minutes: 1 });
    expect(near('15:20')).toBeNull();
    expect(near('15:15', aPrayerState({ prefs: { ...PREFS, inNotch: false } }))).toBeNull();
  });
});

describe('isPast', () => {
  it('says when what was read is about an earlier moment', () => {
    const state = aPrayerState();
    expect(isPast(state, inBandung('15:19'))).toBe(false);
    expect(isPast(state, inBandung('15:20'))).toBe(true);
    // Sunrise ends Subuh, though the next prayer is hours away.
    const subuh = { ...ASHAR, prayer: 'subuh', end: 'terbit', endsAt: inBandung('05:27') } as const;
    const morning = aPrayerState({ ask: subuh });
    expect(isPast(morning, inBandung('05:26'))).toBe(false);
    expect(isPast(morning, inBandung('05:27'))).toBe(true);
    // Another day in the city, though tomorrow's times were not known.
    const unknown = aPrayerState({ next: null });
    expect(isPast(unknown, inBandung('23:59'))).toBe(false);
    expect(isPast(unknown, inBandung('00:00', '2026-12-28'))).toBe(true);
    expect(isPast(OFF, inBandung('15:20'))).toBe(false);
    expect(isPast(null, 0)).toBe(false);
  });
});

describe('a message that waited', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });
  const at = inBandung('15:20');
  const message = {
    id: 1,
    kind: 'prayer',
    title: 'Asr in 10 minutes',
    detail: '15:20, Kota Bandung',
    prayer: { prayer: 'ashar', at },
  } as IslandMessage;
  const title = (now: number) => renewPrayer(message, now, i18n.t)?.title;

  it('says what is true when it shows, or nothing', () => {
    expect(title(at - 4 * 60_000)).toBe('Asr in 4 minutes');
    expect(title(at - 1)).toBe('Asr in 1 minute');
    expect(title(at)).toBe('It is time for Asr');
    expect(title(at + 10 * 60_000)).toBe('It is time for Asr');
    expect(title(at + 11 * 60_000)).toBeUndefined();
  });
});

describe('a question that waited', () => {
  const message: IslandMessage = {
    ...{ id: 1, kind: 'prayer_ask', title: 'old', detail: 'old', stayMs: 15_000 },
    ...{ reminderId: null, agent: null, findingId: null, prayer: null, ask: ASHAR, later: true },
    ...{ meeting: null },
  };
  const waiting = aPrayerState({ ask: ASHAR });
  const at = (time: string, state: PrayerState | null = waiting, ask: PrayerAsk = ASHAR) =>
    renewAsk({ ...message, ask }, state, inBandung(time), i18n.t);
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('counts again, and offers Later only while there is time', () => {
    expect(at('17:50')).toMatchObject({
      title: 'Prayed Asr yet?',
      detail: 'Maghrib at 18:14, in 24 minutes',
      later: true,
    });
    expect(at('18:00')).toMatchObject({ later: false });
    expect(at('18:13')?.detail).toBe('Maghrib at 18:14, in 1 minute');
    expect(at('17:50', null)).not.toBeNull();
  });

  it('is dropped once it was answered or its time is over', () => {
    expect(at('17:50', { ...waiting, prayed: true })).toBeNull();
    expect(at('17:50', { ...waiting, ask: null })).toBeNull();
    expect(at('18:14')).toBeNull();
  });

  it('says the hour that was set for Isya, and an estimate as one', async () => {
    const isya = { ...ASHAR, prayer: 'isya', end: 'hour', time: '22:00', estimate: true } as const;
    const state = aPrayerState({ ask: isya });
    expect(at('17:44', state, isya)?.detail).toBe('Until 22:00, 30 minutes left, estimate');
    await i18n.changeLanguage('id');
    expect(at('17:44', state, isya)).toMatchObject({
      title: 'Sudah sholat Isya?',
      detail: 'Sampai 22:00, 30 menit lagi, perkiraan',
    });
  });
});

describe('a meeting over a prayer that waited', () => {
  const [start, end] = [inBandung('17:30'), inBandung('18:30')];
  const maghrib = inBandung('18:14');
  const message = {
    id: 1,
    kind: 'prayer_meeting',
    title: 'Maghrib 18:14',
    detail: 'During Sync, 17:30 to 18:30',
    meeting: { id: `m|${start}`, startsAt: start, lastAt: maghrib },
  } as IslandMessage;
  const sync = event({ id: `m|${start}`, startMs: start, endMs: end });
  const other = (id: string) => event({ id });
  const before = inBandung('17:25');

  it('shows while the calendar still says so and it has not started', () => {
    expect(renewMeeting(message, [sync], before)).toBe(message);
    expect(renewMeeting(message, [sync], start)).toBeNull();
  });

  it('is dropped when the meeting was moved, deleted or made shorter', () => {
    expect(renewMeeting(message, [{ ...sync, id: 'm|1' }], before)).toBeNull();
    expect(renewMeeting(message, [], before)).toBeNull();
    expect(renewMeeting(message, [{ ...sync, endMs: maghrib }], before)).toBeNull();
    // Three others hide it, which says nothing about it.
    expect(renewMeeting(message, ['a', 'b', 'c'].map(other), before)).toBe(message);
  });
});
