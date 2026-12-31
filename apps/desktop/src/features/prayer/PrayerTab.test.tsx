import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { PrayerState } from '@/lib/ipc/prayer';
import { expectAccessible } from '@/test/a11y';
import { aPrayerState, ASHAR, BANDUNG, inBandung, OFF, PREFS, RAMADAN, TIMES } from '@/test/prayer';
import { PrayerTab } from './PrayerTab';
import type { PrayerView } from './usePrayer';

const done = () => Promise.resolve();
const onRemind = vi.fn();
function show(state: PrayerState, now = inBandung('14:00'), part: Partial<PrayerView> = {}) {
  const prayer: PrayerView = {
    state,
    now,
    failed: false,
    setPrefs: vi.fn(done),
    update: vi.fn(done),
    retry: vi.fn(done),
    mark: vi.fn(done),
    pause: vi.fn(done),
    setRamadan: vi.fn(done),
    ...part,
  };
  return { prayer, ...render(<PrayerTab prayer={prayer} focusable bird onRemind={onRemind} />) };
}
const ember = (container: HTMLElement) =>
  container.querySelectorAll('.tick-lit[data-tone="ember"]').length;

describe('PrayerTab', () => {
  beforeEach(async () => {
    // A Mac in Bandung, wherever the tests run.
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-420);
    await i18n.changeLanguage('en');
  });
  afterEach(() => vi.restoreAllMocks());

  it('says the next prayer first, then the times of the day', async () => {
    const { container } = show(aPrayerState());
    const said = screen.getByText('Next: Asr, 15:20, in 1 h 20 min.');
    const list = screen.getByRole('list', { name: 'Prayer times of today, Kota Bandung' });
    expect(said.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Fajr 04:12', 'Dhuhr 11:54', 'Asr 15:20', 'Maghrib 18:14', 'Isha 19:25']);
    expect(screen.getByText('1 h 20 min')).toBeInTheDocument();
    expect(screen.getByText('Imsak 04:02')).toBeInTheDocument();
    expect(screen.getByText('Sunrise 05:27')).toBeInTheDocument();
    expect(screen.getByText('Source: Kemenag, through myQuran')).toBeInTheDocument();
    expect(ember(container)).toBe(1);
    await expectAccessible(container);
  });

  it('after Isya is about tomorrow, with nothing in ember on the arc of today', () => {
    const { container } = show(
      aPrayerState({
        next: { name: 'subuh', at: inBandung('04:13', '2026-12-28'), estimate: false },
      }),
      inBandung('20:00'),
    );
    expect(screen.getByText('Next: Fajr, tomorrow 04:13, in 8 h 13 min.')).toBeInTheDocument();
    expect(ember(container)).toBe(0);
  });

  it('names the zone when the Mac shows another time', () => {
    const at = inBandung('13:20');
    show(
      aPrayerState({
        place: { ...BANDUNG, name: 'Kota Jayapura', zone: 'WIT' },
        next: { name: 'ashar', at, estimate: false },
      }),
      inBandung('12:00'),
    );
    expect(screen.getAllByText(/WIT/).length).toBeGreaterThan(0);
  });

  it('counts down to the end of the fast in Ramadan, with the next prayer on its own line', async () => {
    const fast = { name: 'iftar', at: inBandung('18:14'), estimate: false } as const;
    const { container, unmount } = show(aPrayerState({ fast }));
    expect(screen.getByText('4 h 14 min')).toBeInTheDocument();
    expect(screen.getByText('Iftar: 18:14, in 4 h 14 min.')).toBeInTheDocument();
    // Once for the eye and once for a screen reader.
    expect(screen.getAllByText('Next: Asr, 15:20, in 1 h 20 min.')).toHaveLength(2);
    await expectAccessible(container);
    unmount();
    // Maghrib is that same moment: it is not said a second time.
    const next = { name: 'maghrib', at: fast.at, estimate: false } as const;
    const last = show(aPrayerState({ fast, next }), inBandung('17:00'));
    expect(screen.getAllByText(/^Next: Maghrib/)).toHaveLength(1);
    last.unmount();
    const imsak = { ...fast, name: 'imsak', at: inBandung('04:03', '2026-12-28') } as const;
    show(aPrayerState({ fast: { ...imsak, estimate: true } }), inBandung('20:03'));
    expect(screen.getByText('8 h')).toBeInTheDocument();
    expect(screen.getByText('tomorrow 04:03')).toBeInTheDocument();
    expect(screen.getByText(/^Estimate/)).toBeInTheDocument();
  });

  it('asks when Ramadan starts until that is answered', async () => {
    const date = '2027-02-05';
    const { prayer, container, unmount } = show(aPrayerState({ date, ramadan: RAMADAN }));
    expect(screen.getByText('Ramadan starts on Monday, February 8?')).toBeInTheDocument();
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('button', { name: 'One day later' }));
    expect(prayer.setRamadan).toHaveBeenLastCalledWith('2027-02-09');
    await userEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(prayer.setRamadan).toHaveBeenLastCalledWith('2027-02-08');
    unmount();
    const begun = show(aPrayerState({ date: '2027-02-08', ramadan: RAMADAN }));
    expect(screen.getByText('Ramadan started on Monday, February 8?')).toBeInTheDocument();
    begun.unmount();
    show(aPrayerState({ date, ramadan: { ...RAMADAN, open: false } }));
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
  });

  it('calls Dzuhur Jumuah on a Friday', () => {
    show(aPrayerState({ jumat: true }));
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items[1]).toBe('Jumuah 11:54');
  });

  it('says that a time is an estimate, of today or of tomorrow', () => {
    const { unmount } = show(aPrayerState({ today: { times: TIMES, estimate: true } }));
    expect(screen.getByText(/^Estimate/)).toBeInTheDocument();
    expect(screen.queryByText(/^Source/)).toBeNull();
    unmount();
    show(aPrayerState({ next: { name: 'ashar', at: inBandung('15:20'), estimate: true } }));
    expect(screen.getByText(/^Estimate/)).toBeInTheDocument();
  });

  it('says which prayers remind, and leads to where they are chosen', async () => {
    const { unmount } = show(aPrayerState());
    await userEvent.click(screen.getByRole('button', { name: 'Remind me' }));
    expect(onRemind).toHaveBeenCalledTimes(1);
    unmount();
    show(aPrayerState({ prefs: { ...PREFS, remind: ['ashar', 'maghrib'] } }));
    expect(screen.getByRole('button', { name: 'Reminds: Asr, Maghrib' })).toBeInTheDocument();
  });

  it('marks the prayer that is on, takes it back, and offers nothing while it is not asked about', async () => {
    const at = inBandung('15:30');
    const { prayer, container, unmount } = show(aPrayerState({ ask: ASHAR }), at);
    await userEvent.click(screen.getByRole('button', { name: 'Mark Asr as prayed' }));
    expect(prayer.mark).toHaveBeenLastCalledWith('ashar', true);
    await expectAccessible(container);
    unmount();
    const marked = show(aPrayerState({ ask: ASHAR, prayed: true }), at);
    const undo = screen.getByRole('button', { name: 'Prayed Asr, undo' });
    expect(undo).toHaveTextContent('Prayed Asr');
    await userEvent.click(undo);
    expect(marked.prayer.mark).toHaveBeenLastCalledWith('ashar', false);
    marked.unmount();
    show(aPrayerState({ pausedUntil: '2027-01-02' }), at);
    expect(screen.queryByRole('button', { name: /prayed/i })).toBeNull();
    expect(screen.getByText(/Questions paused until January 2\./)).toBeInTheDocument();
  });

  it('makes up nothing when tomorrow is not known', () => {
    show(aPrayerState({ next: null }), inBandung('20:00'));
    expect(screen.getAllByText("Tomorrow's times are not here yet.").length).toBeGreaterThan(0);
  });

  it('says which city is on its way', () => {
    show(aPrayerState({ pending: { ...BANDUNG, id: 'x', name: 'Kota Medan' } }));
    expect(screen.getByText(/Kota Medan is being downloaded/)).toBeInTheDocument();
  });

  it('says why there is nothing, and tries again when asked', async () => {
    const nothing = aPrayerState({ today: null, next: null, storedUntil: null });
    const { unmount } = show({ ...nothing, downloading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Downloading the times of Kota Bandung');
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    for (const [problem, words] of [
      ['offline', /slow or away/],
      ['service', /does not answer/],
      ['wrong', /cannot be right/],
      [null, /not downloaded yet/],
    ] as const) {
      const view = show({ ...nothing, problem });
      expect(screen.getByRole('status')).toHaveTextContent(words);
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(view.prayer.retry).toHaveBeenCalledTimes(1);
      view.unmount();
    }
  });

  it('is empty while it is off, and speaks Indonesian', async () => {
    const { container, unmount } = show(OFF);
    expect(container).toBeEmptyDOMElement();
    unmount();
    await i18n.changeLanguage('id');
    show(aPrayerState());
    expect(screen.getByText('Berikutnya: Ashar, 15:20, 1 jam 20 mnt lagi.')).toBeInTheDocument();
  });
});
