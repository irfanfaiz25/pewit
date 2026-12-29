import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { PrayerState } from '@/lib/ipc/prayer';
import { expectAccessible } from '@/test/a11y';
import { aPrayerState, ASHAR, BANDUNG, inBandung, OFF, PREFS, TIMES } from '@/test/prayer';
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
        next: { prayer: 'subuh', at: inBandung('04:13', '2026-12-28'), estimate: false },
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
        next: { prayer: 'ashar', at, estimate: false },
      }),
      inBandung('12:00'),
    );
    expect(screen.getAllByText(/WIT/).length).toBeGreaterThan(0);
  });

  it('says that a time is an estimate, of today or of tomorrow', () => {
    const { unmount } = show(aPrayerState({ today: { times: TIMES, estimate: true } }));
    expect(screen.getByText(/^Estimate/)).toBeInTheDocument();
    expect(screen.queryByText(/^Source/)).toBeNull();
    unmount();
    show(aPrayerState({ next: { prayer: 'ashar', at: inBandung('15:20'), estimate: true } }));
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
