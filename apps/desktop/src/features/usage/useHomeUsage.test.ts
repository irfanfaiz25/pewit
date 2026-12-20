import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summary } from './fixtures';
import { HOME_USAGE_POLL_MS, useHomeUsage } from './useHomeUsage';

function api(enabled: boolean) {
  return {
    enabledGet: vi.fn(() => Promise.resolve(enabled)),
    summary: vi.fn(() => Promise.resolve(summary())),
  };
}

describe('useHomeUsage', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('reads nothing while Home is closed or the reader is off', async () => {
    const closed = api(true);
    const a = renderHook(() => useHomeUsage(closed, false));
    await act(async () => {});
    expect(closed.enabledGet).not.toHaveBeenCalled();
    expect(a.result.current).toBeNull();
    const off = api(false);
    const b = renderHook(() => useHomeUsage(off, true));
    await act(async () => {});
    expect(off.summary).not.toHaveBeenCalled();
    expect(b.result.current).toBeNull();
  });

  it('reads when Home opens and again every half minute, and forgets when it closes', async () => {
    const on = api(true);
    const { result, rerender } = renderHook(({ active }) => useHomeUsage(on, active), {
      initialProps: { active: true },
    });
    await act(async () => {});
    expect(result.current).toMatchObject({ percent: 85 });
    expect(on.summary).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(HOME_USAGE_POLL_MS);
    });
    expect(on.summary).toHaveBeenCalledTimes(2);
    rerender({ active: false });
    await act(async () => {
      vi.advanceTimersByTime(HOME_USAGE_POLL_MS * 2);
    });
    expect(on.summary).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good numbers when a read fails', async () => {
    const on = api(true);
    const { result } = renderHook(() => useHomeUsage(on, true));
    await act(async () => {});
    on.summary.mockRejectedValueOnce(new Error('no'));
    await act(async () => {
      vi.advanceTimersByTime(HOME_USAGE_POLL_MS);
    });
    expect(result.current).toMatchObject({ percent: 85 });
  });
});
