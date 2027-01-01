import { vi } from 'vitest';
import type {
  Prayer,
  PrayerApi,
  PrayerAsk,
  PrayerPlace,
  PrayerPrefs,
  PrayerRamadan,
  PrayerState,
  PrayerTimes,
} from '@/lib/ipc/prayer';

export const BANDUNG: PrayerPlace = {
  id: 'bandung',
  name: 'Kota Bandung',
  province: 'Jawa Barat',
  zone: 'WIB',
};

/** Bandung on 27 December 2026. */
export const TIMES: PrayerTimes = {
  imsak: 242,
  subuh: 252,
  terbit: 327,
  dhuha: 361,
  dzuhur: 714,
  ashar: 920,
  maghrib: 1094,
  isya: 1165,
};

export const PREFS: PrayerPrefs = {
  enabled: true,
  placeId: 'bandung',
  remind: [],
  leadMinutes: 10,
  atTime: false,
  onHome: true,
  inNotch: true,
  ask: [],
  askMinutes: 30,
  isyaUntil: 1320,
  meetings: [],
  jumat: true,
  ramadan: true,
  imsakMinutes: 0,
  iftar: false,
};

/** The instant a clock in Bandung shows this on 27 December 2026. */
export const inBandung = (time: string, day = '2026-12-27') =>
  Date.parse(`${day}T${time}:00+07:00`);

/** Ashar, while it is on and asked about: Maghrib at 18:14 ends it. */
export const ASHAR: PrayerAsk = {
  prayer: 'ashar',
  name: 'ashar',
  end: 'maghrib',
  endsAt: inBandung('18:14'),
  time: '18:14',
  estimate: false,
};

/** At 14:00 in Bandung: Ashar at 15:20 is next. */
export function aPrayerState(part: Partial<PrayerState> = {}): PrayerState {
  return {
    prefs: PREFS,
    place: BANDUNG,
    pending: null,
    date: '2026-12-27',
    today: { times: TIMES, estimate: false },
    next: { name: 'ashar', at: inBandung('15:20'), estimate: false },
    jumat: false,
    fast: null,
    ramadan: null,
    ask: null,
    prayed: false,
    pausedUntil: null,
    storedUntil: '2027-12-31',
    updatedAt: inBandung('09:00'),
    downloading: false,
    problem: null,
    ...part,
  };
}

/** Three days before Ramadan, which may start on Monday 8 February 2027. */
export const RAMADAN: PrayerRamadan = {
  open: true,
  first: '2027-02-08',
  days: 29,
  offered: ['2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10'],
};

/** Off, as it is until the person turns it on. */
export const OFF: PrayerState = aPrayerState({
  prefs: { ...PREFS, enabled: false, placeId: null },
  place: null,
  date: null,
  today: null,
  next: null,
  storedUntil: null,
  updatedAt: null,
});

/** An API that answers with a state, and lets a test change it and say so. */
export function fakePrayerApi(first: PrayerState, places: PrayerPlace[] = [BANDUNG]) {
  let current = first;
  let tell: () => void = () => {};
  const answer = () => Promise.resolve(current);
  const api = {
    get: vi.fn(answer),
    set: vi.fn((prefs: PrayerPrefs) => {
      current = { ...current, prefs };
      return answer();
    }),
    places: vi.fn(() => Promise.resolve(places)),
    update: vi.fn(answer),
    retry: vi.fn(answer),
    mark: vi.fn((_: Prayer, prayed: boolean) => {
      current = { ...current, prayed };
      return answer();
    }),
    later: vi.fn(() => Promise.resolve()),
    pause: vi.fn((pausedUntil: string | null) => {
      current = { ...current, pausedUntil };
      return answer();
    }),
    ramadan: vi.fn((first: string, days: number | null) => {
      const { ramadan } = current;
      current = {
        ...current,
        ramadan: ramadan && { ...ramadan, open: false, first, days: days ?? ramadan.days },
      };
      return answer();
    }),
    onChanged: vi.fn((callback: () => void) => {
      tell = callback;
      return Promise.resolve(() => {
        tell = () => {};
      });
    }),
  } satisfies PrayerApi;
  return {
    api,
    /** What Rust knows from now on; `say` also tells the windows. */
    become(next: PrayerState, say = true) {
      current = next;
      if (say) tell();
    },
  };
}
