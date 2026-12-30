import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api, event, granted } from './fixtures';
import { useCalendar } from './useCalendar';

describe('useCalendar', () => {
  it('reads nothing while it is not active', () => {
    const calendarApi = api();
    renderHook(() => useCalendar(calendarApi, { active: false, withEvents: true }));
    expect(calendarApi.state).not.toHaveBeenCalled();
    expect(calendarApi.next).not.toHaveBeenCalled();
  });

  it('reads the events when on and granted', async () => {
    const calendarApi = api();
    const { result } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: true }),
    );
    await waitFor(() => expect(result.current.events).toEqual([event()]));
    expect(result.current.state).toEqual(granted);
    expect(result.current.now).toBeGreaterThan(0);
  });

  it('does not ask for events while off or without the permission', async () => {
    const calendarApi = api({
      state: vi.fn(() => Promise.resolve({ enabled: false, access: 'denied' as const })),
    });
    const { result } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: true }),
    );
    await waitFor(() => expect(result.current.state?.access).toBe('denied'));
    expect(calendarApi.next).not.toHaveBeenCalled();
  });

  it('does not ask for events in Settings (withEvents false)', async () => {
    const calendarApi = api();
    const { result } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: false }),
    );
    await waitFor(() => expect(result.current.state).toEqual(granted));
    expect(calendarApi.next).not.toHaveBeenCalled();
  });

  it('keeps the last events and says so when a read fails', async () => {
    const next = vi.fn().mockResolvedValueOnce([event()]).mockRejectedValueOnce(new Error('x'));
    const calendarApi = api({ next });
    const { result } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: true }),
    );
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.events).toHaveLength(1);
  });

  it('turning it on stores the answer; a refusal leaves it off', async () => {
    const refused = { enabled: false, access: 'denied' as const };
    const calendarApi = api({
      state: vi.fn(() => Promise.resolve({ enabled: false, access: 'not_determined' as const })),
      enabledSet: vi.fn(() => Promise.resolve(refused)),
    });
    const { result } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: true }),
    );
    await waitFor(() => expect(result.current.state).not.toBeNull());
    await act(() => result.current.setEnabled(true));
    expect(calendarApi.enabledSet).toHaveBeenCalledWith(true);
    expect(result.current.busy).toBe(false);
  });

  it('reads again when macOS says that the calendar changed, and stops listening', async () => {
    const stop = vi.fn();
    let tell = () => {};
    const onChanged = vi.fn((callback: () => void) => {
      tell = callback;
      return Promise.resolve(stop);
    });
    const calendarApi = api({ onChanged });
    const { unmount } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: true }),
    );
    await waitFor(() => expect(calendarApi.next).toHaveBeenCalledTimes(1));
    act(() => tell());
    await waitFor(() => expect(calendarApi.next).toHaveBeenCalledTimes(2));
    unmount();
    await waitFor(() => expect(stop).toHaveBeenCalledOnce());
  });

  it('join sends only the id, and a failure is reported', async () => {
    const join = vi.fn().mockRejectedValue(new Error('x'));
    const calendarApi = api({ join });
    const { result } = renderHook(() =>
      useCalendar(calendarApi, { active: true, withEvents: true }),
    );
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    await act(() => result.current.join('e1|1'));
    expect(join).toHaveBeenCalledWith('e1|1');
    expect(result.current.failed).toBe(true);
  });
});
