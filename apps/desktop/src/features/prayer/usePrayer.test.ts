import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aPrayerState, fakePrayerApi, inBandung, OFF, PREFS } from '@/test/prayer';
import { usePrayer } from './usePrayer';

const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));

describe('usePrayer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(inBandung('14:00') + 20_000);
  });
  afterEach(() => vi.useRealTimers());

  it('reads once and has no timer while it is not on the screen', async () => {
    const { api } = fakePrayerApi(aPrayerState());
    const { result } = renderHook(() => usePrayer(api, { active: false }));
    await settle();
    expect(result.current.state?.place?.name).toBe('Kota Bandung');
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('has no timer while it is off, even on the screen', async () => {
    const { api } = fakePrayerApi(OFF);
    renderHook(() => usePrayer(api, { active: true }));
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads again at each new minute while it is seen, and stops after', async () => {
    const { api } = fakePrayerApi(aPrayerState());
    const { result, rerender } = renderHook(({ active }) => usePrayer(api, { active }), {
      initialProps: { active: true },
    });
    await settle();
    const before = api.get.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(39_000));
    expect(api.get).toHaveBeenCalledTimes(before);
    await act(async () => vi.advanceTimersByTimeAsync(2_000));
    expect(api.get).toHaveBeenCalledTimes(before + 1);
    expect(result.current.now).toBeGreaterThanOrEqual(inBandung('14:01'));
    await act(async () => vi.advanceTimersByTimeAsync(3 * 60_000));
    expect(api.get).toHaveBeenCalledTimes(before + 4);
    rerender({ active: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads again once what it knows is past the clock of the page, without a timer', async () => {
    const { api } = fakePrayerApi(aPrayerState());
    const { rerender } = renderHook(({ clock }) => usePrayer(api, { active: false, clock }), {
      initialProps: { clock: inBandung('15:19') },
    });
    await settle();
    expect(api.get).toHaveBeenCalledTimes(1);
    // Rust still answers with the old times: once for a minute, not again and again.
    rerender({ clock: inBandung('15:20') });
    await settle();
    expect(api.get).toHaveBeenCalledTimes(2);
    rerender({ clock: inBandung('15:21') });
    await settle();
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('builds a second choice on the first while that one is on its way', async () => {
    const { api } = fakePrayerApi(aPrayerState());
    const { result } = renderHook(() => usePrayer(api, { active: false }));
    await settle();
    await act(async () => {
      const { setPrefs } = result.current;
      const add = (prayer: 'subuh' | 'isya') =>
        setPrefs(({ remind }) => ({ remind: [...remind, prayer] }));
      await Promise.all([add('subuh'), add('isya')]);
    });
    expect(api.set).toHaveBeenLastCalledWith({ ...PREFS, remind: ['subuh', 'isya'] });
    expect(result.current.state?.prefs.remind).toEqual(['subuh', 'isya']);
  });

  it('hears of a change', async () => {
    const { api, become } = fakePrayerApi(OFF);
    const { result } = renderHook(() => usePrayer(api, { active: false }));
    await settle();
    become(aPrayerState());
    await settle();
    expect(result.current.state?.place?.name).toBe('Kota Bandung');
  });

  it('keeps the last times when a read fails', async () => {
    const { api, become } = fakePrayerApi(aPrayerState());
    const { result } = renderHook(() => usePrayer(api, { active: false }));
    await settle();
    api.get.mockRejectedValueOnce(new Error('no'));
    become(OFF);
    await settle();
    expect(result.current.state?.place?.name).toBe('Kota Bandung');
    expect(result.current.failed).toBe(false);
  });

  it('drops an answer that a newer one overtook', async () => {
    const { api, become } = fakePrayerApi(aPrayerState());
    const { result } = renderHook(() => usePrayer(api, { active: false }));
    await settle();
    let late: (state: ReturnType<typeof aPrayerState>) => void = () => {};
    api.get.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    become(OFF);
    become(aPrayerState({ downloading: true }));
    await settle();
    late(OFF);
    await settle();
    expect(result.current.state?.downloading).toBe(true);
  });

  it('saves a part of the choice with the rest as it was, and says when it could not', async () => {
    const { api } = fakePrayerApi(OFF);
    const { result } = renderHook(() => usePrayer(api, { active: false }));
    await settle();
    await act(() => result.current.setPrefs({ enabled: true }));
    expect(api.set).toHaveBeenCalledWith({ ...PREFS, placeId: null, enabled: true });
    expect(result.current.state?.prefs.enabled).toBe(true);
    api.set.mockRejectedValueOnce(new Error('no'));
    await act(() => result.current.setPrefs({ placeId: 'x' }));
    expect(result.current.failed).toBe(true);
    await act(() => result.current.setPrefs({ placeId: 'bandung' }));
    expect(result.current.failed).toBe(false);
  });
});
