import { act, renderHook } from '@testing-library/react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAG_START_PX, useFloatDrag } from './useFloatDrag';

const floatTo = vi.fn((offset: number, done: boolean) => {
  void offset;
  void done;
  return Promise.resolve();
});

function pointer(screenX: number, extra: Partial<ReactPointerEvent<HTMLElement>> = {}) {
  return {
    pointerId: 1,
    button: 0,
    screenX,
    currentTarget: { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() },
    ...extra,
  } as unknown as ReactPointerEvent<HTMLElement>;
}

/** Lets the frame the hook waits for elapse under fake timers. */
const frame = () => vi.advanceTimersByTimeAsync(20);

describe('useFloatDrag', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    floatTo.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('follows the pointer from the place the pill rests, once per frame, and saves on release', async () => {
    const { result } = renderHook(() => useFloatDrag({ floatTo }, true, 50));
    const { handlers } = result.current;
    act(() => handlers.onPointerDown(pointer(400)));
    act(() => handlers.onPointerMove(pointer(430)));
    act(() => handlers.onPointerMove(pointer(460)));
    await act(frame);
    // Two moves in one frame make one call, with the last place.
    expect(floatTo).toHaveBeenCalledTimes(1);
    expect(floatTo).toHaveBeenLastCalledWith(110, false);
    act(() => handlers.onPointerUp(pointer(460)));
    expect(floatTo).toHaveBeenLastCalledWith(110, true);
  });

  it('keeps a press that hardly moves a click', async () => {
    const { result } = renderHook(() => useFloatDrag({ floatTo }, true, 0));
    const { handlers } = result.current;
    act(() => handlers.onPointerDown(pointer(400)));
    act(() => handlers.onPointerMove(pointer(400 + DRAG_START_PX - 1)));
    act(() => handlers.onPointerUp(pointer(402)));
    await act(frame);
    expect(floatTo).not.toHaveBeenCalled();
    expect(result.current.wasDragged()).toBe(false);
  });

  it('swallows the click that ends a drag, and only that one', async () => {
    const { result } = renderHook(() => useFloatDrag({ floatTo }, true, 0));
    const { handlers } = result.current;
    act(() => handlers.onPointerDown(pointer(400)));
    act(() => handlers.onPointerMove(pointer(480)));
    act(() => handlers.onPointerUp(pointer(480)));
    expect(result.current.wasDragged()).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.wasDragged()).toBe(false);
  });

  it('starts the next drag where the last one ended', async () => {
    const { result } = renderHook(() => useFloatDrag({ floatTo }, true, 0));
    const { handlers } = result.current;
    act(() => handlers.onPointerDown(pointer(100)));
    act(() => handlers.onPointerMove(pointer(160)));
    act(() => handlers.onPointerUp(pointer(160)));
    act(() => handlers.onPointerDown(pointer(500)));
    act(() => handlers.onPointerMove(pointer(520)));
    await act(frame);
    expect(floatTo).toHaveBeenLastCalledWith(80, false);
  });

  it('does nothing on a Mac with a notch, for another button, or for another pointer', async () => {
    const off = renderHook(() => useFloatDrag({ floatTo }, false, 0));
    act(() => off.result.current.handlers.onPointerDown(pointer(100)));
    act(() => off.result.current.handlers.onPointerMove(pointer(300)));
    const on = renderHook(() => useFloatDrag({ floatTo }, true, 0));
    act(() => on.result.current.handlers.onPointerDown(pointer(100, { button: 2 })));
    act(() => on.result.current.handlers.onPointerMove(pointer(300)));
    act(() => on.result.current.handlers.onPointerDown(pointer(100)));
    act(() => on.result.current.handlers.onPointerMove(pointer(300, { pointerId: 2 })));
    await act(frame);
    expect(floatTo).not.toHaveBeenCalled();
  });
});
