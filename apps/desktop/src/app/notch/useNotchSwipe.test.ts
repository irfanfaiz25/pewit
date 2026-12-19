import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { NotchSwipeApi } from '@/lib/ipc/notchSwipe';
import { useNotchSwipe } from './useNotchSwipe';

function fakeApi(stored: Promise<boolean>) {
  let changed: (on: boolean) => void = () => {};
  const api: NotchSwipeApi = {
    get: () => stored,
    set: () => Promise.resolve(),
    onChanged: (callback) => {
      changed = callback;
      return Promise.resolve(() => {});
    },
  };
  return { api, change: (on: boolean) => changed(on) };
}

describe('useNotchSwipe', () => {
  it('is on, takes the stored value, then follows Settings', async () => {
    const { api, change } = fakeApi(Promise.resolve(false));
    const { result } = renderHook(() => useNotchSwipe(api));
    expect(result.current).toBe(true);
    await act(async () => {});
    expect(result.current).toBe(false);
    act(() => change(true));
    expect(result.current).toBe(true);
  });

  it('stays on when the setting cannot be read, and ignores a value that is not a boolean', async () => {
    const { api, change } = fakeApi(Promise.reject(new Error('no store')));
    const { result } = renderHook(() => useNotchSwipe(api));
    await act(async () => {});
    expect(result.current).toBe(true);
    act(() => change('off' as unknown as boolean));
    expect(result.current).toBe(true);
  });
});
