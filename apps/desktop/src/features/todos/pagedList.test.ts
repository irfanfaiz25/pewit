import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LIST_PAGE, rowsFor, usePagedList } from './pagedList';

describe('rowsFor', () => {
  it('keeps what is mounted when the row is already there, else rounds up to whole pages', () => {
    expect(rowsFor(10, LIST_PAGE)).toBe(LIST_PAGE);
    expect(rowsFor(LIST_PAGE, LIST_PAGE)).toBe(2 * LIST_PAGE);
    expect(rowsFor(3 * LIST_PAGE + 1, LIST_PAGE)).toBe(4 * LIST_PAGE);
  });
});

describe('usePagedList', () => {
  it('mounts a page, then more, never past the end, and starts over for another list', () => {
    const { result, rerender } = renderHook(
      ({ total, key }: { total: number; key: string }) => usePagedList(total, key),
      { initialProps: { total: 5_000, key: 'a' } },
    );
    expect(result.current.shown).toBe(LIST_PAGE);
    expect(result.current.remaining).toBe(5_000 - LIST_PAGE);
    act(() => result.current.more());
    expect(result.current.shown).toBe(2 * LIST_PAGE);
    act(() => result.current.reach(4_999));
    expect(result.current.shown).toBe(5_000);
    expect(result.current.remaining).toBe(0);

    rerender({ total: 5_000, key: 'b' });
    expect(result.current.shown).toBe(LIST_PAGE);
    rerender({ total: 3, key: 'b' });
    expect(result.current.shown).toBe(3);
    expect(result.current.remaining).toBe(0);
  });
});
