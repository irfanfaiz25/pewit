import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { PrayerState } from '@/lib/ipc/prayer';
import { expectAccessible } from '@/test/a11y';
import { aPrayerState, BANDUNG, inBandung, OFF, PREFS, TIMES } from '@/test/prayer';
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
    ...part,
  };
  return { prayer, ...render(<PrayerTab prayer={prayer} focusable bird onRemind={onRemind} />) };
}
const ember = (container: HTMLElement) =>
  container.querySelectorAll('.tick-lit[data-tone="ember"]').length;

describe('PrayerTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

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
    // The tests run in one zone; the city that is not in it says so.
    const here = -new Date(inBandung('14:00')).getTimezoneOffset();
    const zone = here === 540 ? 'WIB' : 'WIT';
    const at = inBandung('13:20');
    show(
      aPrayerState({
        place: { ...BANDUNG, name: 'Kota Jayapura', zone },
        next: { prayer: 'ashar', at, estimate: false },
      }),
      inBandung('12:00'),
    );
    expect(screen.getAllByText(new RegExp(zone)).length).toBeGreaterThan(0);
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
      ['offline', /No connection/],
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
