import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import type { PrayerPlace, PrayerState } from '@/lib/ipc/prayer';
import { expectAccessible } from '@/test/a11y';
import { aPrayerState, BANDUNG, fakePrayerApi, OFF, PREFS, RAMADAN } from '@/test/prayer';
import { PrayerSection } from './PrayerSection';
import { usePrayer } from './usePrayer';

const place = (id: string, name: string): PrayerPlace => ({ ...BANDUNG, id, name });
const PLACES = [
  BANDUNG,
  place('kab', 'Kab. Bandung'),
  place('west', 'Kab. Bandung Barat'),
  place('bogor', 'Kota Bogor'),
];

async function show(state: PrayerState, hasCalendar = false) {
  const fake = fakePrayerApi(state, PLACES);
  function Section() {
    const prayer = usePrayer(fake.api, { active: false });
    return <PrayerSection prayer={prayer} api={fake.api} hasCalendar={hasCalendar} />;
  }
  const view = render(<Section />);
  await act(async () => {});
  return { ...fake, ...view };
}
const chosenOff = (): PrayerState => ({
  ...OFF,
  prefs: { ...PREFS, enabled: true, placeId: null },
});

describe('PrayerSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is off by default, says what would be sent, and asks for nothing', async () => {
    const { api, container } = await show(OFF);
    const toggle = screen.getByRole('switch', { name: 'Show prayer times' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/Only the city and the month are sent/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(api.places).not.toHaveBeenCalled();
    await expectAccessible(container);
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith({ ...PREFS, placeId: null, enabled: true });
    expect(await screen.findByRole('combobox', { name: 'City' })).toBeInTheDocument();
    // Without a city there is nothing to say about the times yet.
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('finds and chooses a city with the keyboard alone', async () => {
    const { api, container } = await show(chosenOff());
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('bandung');
    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.firstChild?.textContent)).toEqual([
      'Kota Bandung',
      'Kab. Bandung',
      'Kab. Bandung Barat',
    ]);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('3 cities found')).toBeInTheDocument();
    await expectAccessible(container);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('combobox')).toHaveAttribute(
      'aria-activedescendant',
      screen.getAllByRole('option')[1]?.id,
    );
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(screen.getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(api.set).toHaveBeenCalledWith({ ...PREFS, placeId: 'bandung' });
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('chooses with a click, and gives up with Escape or by leaving', async () => {
    const { api } = await show(aPrayerState());
    const user = userEvent.setup();
    const field = screen.getByRole('combobox');
    expect(field).toHaveValue('Kota Bandung, Jawa Barat');
    await user.click(field);
    await user.keyboard('bog');
    await user.keyboard('{Escape}');
    expect(field).toHaveValue('Kota Bandung, Jawa Barat');
    await user.clear(field);
    await user.type(field, 'nowhere');
    expect(screen.getByText(/No city with that name/)).toBeInTheDocument();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(field).toHaveValue('Kota Bandung, Jawa Barat');
    expect(api.set).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, 'bog');
    await user.click(screen.getByRole('option', { name: /Kota Bogor/ }));
    expect(api.set).toHaveBeenCalledWith({ ...PREFS, placeId: 'bogor' });
  });

  it('says how far the times reach and asks for them again', async () => {
    const { api } = await show(aPrayerState());
    expect(screen.getByText(/Official times until December 31, 2027/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update times' }));
    expect(api.update).toHaveBeenCalledTimes(1);
  });

  it('says that it downloads, and what the notch shows meanwhile', async () => {
    await show(aPrayerState({ downloading: true, pending: PLACES[3] ?? null }));
    expect(screen.getByText('Downloading the times of Kota Bogor…')).toBeInTheDocument();
    expect(
      screen.getByText('Until they are here, the notch shows Kota Bandung.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('Kota Bogor, Jawa Barat');
    expect(screen.getByRole('button', { name: 'Update times' })).toBeDisabled();
  });

  it('says what went wrong and tries again', async () => {
    const { api } = await show(aPrayerState({ problem: 'offline' }));
    expect(screen.getByText(/connection to myQuran is slow or away/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(api.retry).toHaveBeenCalledTimes(1);
  });

  it('reminds of nothing until a prayer is picked, then asks how long before', async () => {
    const { api, container } = await show(aPrayerState());
    const user = userEvent.setup();
    const reminds = screen.getByRole('group', { name: 'Prayers that remind' });
    expect(screen.queryByRole('group', { name: 'How long before' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Also say when it begins' })).toBeNull();
    await user.click(within(reminds).getByRole('checkbox', { name: 'Maghrib' }));
    await user.click(within(reminds).getByRole('checkbox', { name: 'Fajr' }));
    // In the order of the day, not of the clicks.
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, remind: ['subuh', 'maghrib'] });
    const lead = within(screen.getByRole('group', { name: 'How long before' }));
    expect(lead.getByRole('button', { name: '10 min' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('switch', { name: 'Also say when it begins' }));
    expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({ atTime: true }));
    await expectAccessible(container);
    await user.click(screen.getByRole('button', { name: 'At its time' }));
    expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({ leadMinutes: 0 }));
    expect(screen.queryByRole('switch', { name: 'Also say when it begins' })).toBeNull();
    await user.click(within(reminds).getByRole('checkbox', { name: 'Maghrib' }));
    expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({ remind: ['subuh'] }));
  });

  it('asks about nothing until a prayer is picked, then how long before', async () => {
    const { api, container } = await show(aPrayerState());
    const user = userEvent.setup();
    const which = screen.getByRole('group', { name: 'Prayers to ask about' });
    expect(screen.queryByRole('group', { name: 'How long before it ends' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Pause until…' })).toBeNull();
    await user.click(within(which).getByRole('checkbox', { name: 'Asr' }));
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, ask: ['ashar'] });
    // The hour is for Isya only.
    expect(screen.queryByRole('combobox', { name: 'Isha: ask before' })).toBeNull();
    await user.click(within(which).getByRole('checkbox', { name: 'Isha' }));
    const hour = screen.getByRole('combobox', { name: 'Isha: ask before' });
    expect(hour).toHaveDisplayValue('22:00');
    expect([...hour.children].map((one) => one.textContent)).toEqual(
      '20:30 21:00 21:30 22:00 22:30 23:00 23:30 00:00 00:30 01:00 01:30 02:00 02:30 03:00'.split(
        ' ',
      ),
    );
    await user.selectOptions(hour, '00:30');
    expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({ isyaUntil: 30 }));
    const wait = screen.getByRole('group', { name: 'How long before it ends' });
    expect(within(wait).getByRole('button', { name: '30 min' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(wait).getByRole('button', { name: '45 min' }));
    expect(api.set).toHaveBeenLastCalledWith(expect.objectContaining({ askMinutes: 45 }));
    await expectAccessible(container);
  });

  it('looks for prayers in meetings only while the calendar is on', async () => {
    const { api, container, unmount } = await show(aPrayerState(), true);
    const which = screen.getByRole('group', { name: 'Prayers to look for in meetings' });
    await userEvent.click(within(which).getByRole('checkbox', { name: 'Maghrib' }));
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, meetings: ['maghrib'] });
    await expectAccessible(container);
    unmount();
    await show(aPrayerState());
    expect(screen.queryByRole('group', { name: 'Prayers to look for in meetings' })).toBeNull();
  });

  it('pauses the questions for up to 15 days, and goes on when asked', async () => {
    const { api } = await show(aPrayerState({ prefs: { ...PREFS, ask: ['ashar'] } }));
    const field = screen.getByRole('combobox', { name: 'Pause until…' });
    const days = [...field.children].slice(1);
    expect(days).toHaveLength(15);
    expect(days[0]).toHaveTextContent('Monday, December 28');
    expect(days[14]).toHaveTextContent('Monday, January 11');
    await userEvent.selectOptions(field, '2027-01-02');
    expect(api.pause).toHaveBeenLastCalledWith('2027-01-02');
    expect(await screen.findByText('Paused until Saturday, January 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Resume now' }));
    expect(api.pause).toHaveBeenLastCalledWith(null);
    expect(await screen.findByRole('combobox', { name: 'Pause until…' })).toBeInTheDocument();
  });

  it('shows on Home and in the closed notch unless told not to', async () => {
    const { api } = await show(aPrayerState());
    await userEvent.click(screen.getByRole('switch', { name: 'Show on Home' }));
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, onHome: false });
    await userEvent.click(screen.getByRole('switch', { name: 'Show in the closed notch' }));
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, onHome: false, inNotch: false });
  });

  it('says when a choice could not be saved', async () => {
    const { api } = await show(OFF);
    api.set.mockRejectedValueOnce(new Error('no'));
    await userEvent.click(screen.getByRole('switch'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save this');
    expect(screen.getByRole('switch')).not.toBeChecked();
  });

  it('lets a person say when Ramadan is, and remind of a fast, each off until picked', async () => {
    const state = aPrayerState({ date: '2027-02-05', ramadan: RAMADAN });
    const { api, container } = await show(state);
    const imsak = screen.getByRole('group', { name: 'Remind before imsak' });
    expect(within(imsak).getByRole('button', { name: 'Off' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const iftar = screen.getByRole('switch', { name: 'Say when it is time to break the fast' });
    expect(iftar).not.toBeChecked();
    expect(screen.queryByRole('combobox', { name: 'First day of fasting' })).toBeNull();
    await expectAccessible(container);

    await userEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(api.ramadan).toHaveBeenLastCalledWith('2027-02-08', null);
    const last = await screen.findByRole('combobox', { name: 'Last day of fasting' });
    expect(
      within(last)
        .getAllByRole('option')
        .map((one) => one.textContent),
    ).toEqual(['Monday, March 8', 'Tuesday, March 9']);
    await userEvent.selectOptions(last, '30');
    expect(api.ramadan).toHaveBeenLastCalledWith('2027-02-08', 30);
    const first = screen.getByRole('combobox', { name: 'First day of fasting' });
    await userEvent.selectOptions(first, '2027-02-09');
    expect(api.ramadan).toHaveBeenLastCalledWith('2027-02-09', null);
    await expectAccessible(container);

    await userEvent.click(within(imsak).getByRole('button', { name: '30 min' }));
    await userEvent.click(iftar);
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, imsakMinutes: 30, iftar: true });
    await userEvent.click(screen.getByRole('switch', { name: 'Ramadan' }));
    expect(
      screen.queryByRole('switch', { name: 'Say when it is time to break the fast' }),
    ).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: 'Say Jumuah on Fridays' }));
    expect(api.set).toHaveBeenLastCalledWith(
      expect.objectContaining({ ramadan: false, jumat: false }),
    );
  });
});
