import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import type { IslandMessage } from '@/lib/ipc/island';
import { aPrayerState, inBandung, OFF, PREFS } from '@/test/prayer';
import { isPast, nearPrayer, prayersAhead } from './near';
import { renewPrayer } from './renew';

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
