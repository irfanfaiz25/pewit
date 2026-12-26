import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NowRow } from '@/lib/ipc/now';
import { CLOCK_TICK_MS, useWorkRuns } from './useWorkRuns';

const working = (id: string): NowRow => ({
  kind: 'agent_working',
  id,
  title: id,
  spaceId: null,
  date: null,
  time: null,
  agent: 'claude',
  count: null,
});

describe('useWorkRuns', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it('times an agent from the look that saw it start, and ticks only while Home is open', () => {
    const none: NowRow[] = [];
    const a = working('a');
    const { result, rerender } = renderHook(({ rows, active }) => useWorkRuns(rows, true, active), {
      initialProps: { rows: none, active: false },
    });
    expect(result.current(a)).toBeNull();
    vi.setSystemTime(5_000);
    rerender({ rows: [a], active: true });
    vi.setSystemTime(8_000);
    expect(result.current(a)).toBe(3_000);
    // The clock is redrawn every second while it is open.
    let renders = 0;
    const list = [a];
    const counted = renderHook(() => {
      renders += 1;
      return useWorkRuns(list, true, true);
    });
    const before = renders;
    for (let second = 0; second < 3; second += 1) {
      act(() => {
        vi.advanceTimersByTime(CLOCK_TICK_MS);
      });
    }
    expect(renders - before).toBe(3);
    // Closed, it does not tick at all.
    counted.unmount();
    const closed = renderHook(() => {
      renders += 1;
      return useWorkRuns(list, true, false);
    });
    const still = renders;
    act(() => {
      vi.advanceTimersByTime(CLOCK_TICK_MS * 5);
    });
    expect(renders).toBe(still);
    closed.unmount();
  });

  it('knows no start for an agent that was already working when the list was first read', () => {
    const a = working('a');
    const list = [a];
    const { result } = renderHook(() => useWorkRuns(list, true, true));
    expect(result.current(a)).toBeNull();
  });

  it('waits for the first read before it looks at anything', () => {
    const a = working('a');
    const list = [a];
    const { result, rerender } = renderHook(({ ready }) => useWorkRuns(list, ready, false), {
      initialProps: { ready: false },
    });
    expect(result.current(a)).toBeNull();
    // The first look only primes it: an agent already there has no known start.
    rerender({ ready: true });
    expect(result.current(a)).toBeNull();
  });
});
