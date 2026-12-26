import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ItemsChanged } from '@/lib/ipc/generated/ItemsChanged';
import type { NowList } from '@/lib/ipc/now';
import { useNow } from './useNow';

const some = (title: string): NowList => ({
  rows: [
    {
      kind: 'overdue',
      id: title,
      title,
      spaceId: null,
      date: null,
      time: null,
      agent: null,
      count: null,
    },
  ],
  more: 0,
  urgent: 0,
});

function setup() {
  let changed: ((event: ItemsChanged) => void) | null = null;
  const stop = vi.fn();
  const data = {
    onChanged: vi.fn((callback: (event: ItemsChanged) => void) => {
      changed = callback;
      return Promise.resolve(stop);
    }),
  };
  const list = vi.fn((limit: number) => {
    void limit;
    return Promise.resolve(some('one'));
  });
  return { data, api: { list }, list, stop, fire: () => changed?.({} as ItemsChanged) };
}

describe('useNow', () => {
  it('reads when active, not before, and again when something changes', async () => {
    const s = setup();
    const { result, rerender } = renderHook(({ active }) => useNow(s.api, s.data, active, 4), {
      initialProps: { active: false },
    });
    await act(async () => {});
    expect(s.list).not.toHaveBeenCalled();
    rerender({ active: true });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(s.list).toHaveBeenCalledWith(4);
    expect(result.current.list.rows[0]?.title).toBe('one');

    s.list.mockResolvedValueOnce(some('two'));
    act(() => s.fire());
    await waitFor(() => expect(result.current.list.rows[0]?.title).toBe('two'));
  });

  it('keeps the last list and says so when a read fails', async () => {
    const s = setup();
    const { result } = renderHook(() => useNow(s.api, s.data, true));
    await waitFor(() => expect(result.current.loading).toBe(false));
    s.list.mockRejectedValueOnce(new Error('x'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.list.rows[0]?.title).toBe('one');
  });

  it('drops an older answer that arrives after a newer one', async () => {
    const s = setup();
    let slow: (value: NowList) => void = () => {};
    s.list.mockImplementationOnce(() => new Promise<NowList>((resolve) => (slow = resolve)));
    const { result } = renderHook(() => useNow(s.api, s.data, true));
    s.list.mockResolvedValueOnce(some('new'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.list.rows[0]?.title).toBe('new'));
    await act(async () => slow(some('old')));
    expect(result.current.list.rows[0]?.title).toBe('new');
  });

  it('stops listening when it goes away', async () => {
    const s = setup();
    const { unmount } = renderHook(() => useNow(s.api, s.data, true));
    await act(async () => {});
    unmount();
    expect(s.stop).toHaveBeenCalled();
  });
});
