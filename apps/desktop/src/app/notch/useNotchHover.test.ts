import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HOVER_DEFAULT, type NotchHover, type NotchHoverApi } from '@/lib/ipc/notchHover';
import { useNotchHover } from './useNotchHover';

function fakeApi(stored: Promise<NotchHover>) {
  let changed: (hover: NotchHover) => void = () => {};
  const api: NotchHoverApi = {
    get: () => stored,
    set: (hover) => Promise.resolve(hover),
    onChanged: (callback) => {
      changed = callback;
      return Promise.resolve(() => {});
    },
  };
  return { api, change: (hover: NotchHover) => changed(hover) };
}

describe('useNotchHover', () => {
  it('starts from the defaults, takes the stored waits, then follows Settings', async () => {
    const { api, change } = fakeApi(Promise.resolve({ openMs: 500, closeMs: 1000 }));
    const { result } = renderHook(() => useNotchHover(api));
    expect(result.current).toEqual(HOVER_DEFAULT);
    await act(async () => {});
    expect(result.current).toEqual({ openMs: 500, closeMs: 1000 });
    act(() => change({ openMs: 250, closeMs: 100 }));
    expect(result.current).toEqual({ openMs: 250, closeMs: 100 });
  });

  it('ignores a value that is not a pair of waits', async () => {
    const { api, change } = fakeApi(Promise.resolve(null as unknown as NotchHover));
    const { result } = renderHook(() => useNotchHover(api));
    await act(async () => {});
    expect(result.current).toEqual(HOVER_DEFAULT);
    act(() => change({ openMs: Number.NaN, closeMs: 100 }));
    expect(result.current).toEqual(HOVER_DEFAULT);
  });

  it('keeps the defaults when the waits cannot be read', async () => {
    const { api } = fakeApi(Promise.reject(new Error('no store')));
    const { result } = renderHook(() => useNotchHover(api));
    await act(async () => {});
    expect(result.current).toEqual(HOVER_DEFAULT);
  });
});
