import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNDO_MS } from './undo';
import { useUndoOffer } from './useUndoOffer';

describe('useUndoOffer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('holds the item until the time is up', () => {
    const { result } = renderHook(() => useUndoOffer<string>());
    act(() => result.current.offer('a'));
    expect(result.current.offered).toBe('a');
    act(() => vi.advanceTimersByTime(UNDO_MS - 1));
    expect(result.current.offered).toBe('a');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.offered).toBeNull();
  });

  it('a newer item replaces the old one and restarts the time', () => {
    const { result } = renderHook(() => useUndoOffer<string>());
    act(() => result.current.offer('a'));
    act(() => vi.advanceTimersByTime(UNDO_MS - 100));
    act(() => result.current.offer('b'));
    act(() => vi.advanceTimersByTime(200));
    expect(result.current.offered).toBe('b');
  });

  it('can be cleared at once', () => {
    const { result } = renderHook(() => useUndoOffer<string>());
    act(() => result.current.offer('a'));
    act(() => result.current.clear());
    expect(result.current.offered).toBeNull();
  });
});
