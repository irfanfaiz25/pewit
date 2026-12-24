import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHRINK_WAIT_MS, useBodyZone } from './useBodyZone';

const setBody = vi.fn((body: number | null) => {
  void body;
  return Promise.resolve();
});
const api = { setBody };

const start = (open: boolean, body: number | null) =>
  renderHook(
    (props: { open: boolean; body: number | null }) => useBodyZone(api, props.open, props.body),
    { initialProps: { open, body } },
  );

describe('useBodyZone', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setBody.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('says nothing while the panel is closed or its height is not known', () => {
    const { rerender } = start(false, 340);
    rerender({ open: true, body: null });
    expect(setBody).not.toHaveBeenCalled();
  });

  it('reports the height when the panel opens, and forgets it when it closes', () => {
    const { rerender } = start(true, 340);
    expect(setBody).toHaveBeenCalledExactlyOnceWith(340);
    rerender({ open: false, body: 340 });
    expect(setBody).toHaveBeenLastCalledWith(null);
    // Opening again at the same height says it again.
    rerender({ open: true, body: 340 });
    expect(setBody).toHaveBeenLastCalledWith(340);
  });

  it('reports a taller body at once and a shorter one after the shape has shrunk', () => {
    const { rerender } = start(true, 340);
    rerender({ open: true, body: 500 });
    expect(setBody).toHaveBeenLastCalledWith(500);
    setBody.mockClear();
    rerender({ open: true, body: 300 });
    expect(setBody).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(SHRINK_WAIT_MS);
    });
    expect(setBody).toHaveBeenLastCalledWith(300);
  });

  it('drops a shrink that was undone before it was reported', () => {
    const { rerender } = start(true, 340);
    rerender({ open: true, body: 300 });
    rerender({ open: true, body: 340 });
    act(() => {
      vi.advanceTimersByTime(SHRINK_WAIT_MS * 2);
    });
    expect(setBody).toHaveBeenCalledExactlyOnceWith(340);
  });
});
