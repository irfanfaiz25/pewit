import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNowMs } from './useNowMs';

describe('useNowMs', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts at the current time and moves on every minute', () => {
    vi.setSystemTime(1_000_000);
    const { result } = renderHook(() => useNowMs());
    expect(result.current).toBe(1_000_000);
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current).toBe(1_060_000);
  });

  it('stops its timer when it goes away', () => {
    const { unmount } = renderHook(() => useNowMs());
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
