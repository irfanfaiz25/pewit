import { act, renderHook } from '@testing-library/react';
import type { WheelEvent as ReactWheelEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { NotchState } from '@/lib/ipc/notch';
import { useSwipe } from './useSwipe';

let time = 1000;
/** A wheel event as React hands it over: `timeStamp` moves on 10 ms each time. */
function wheel(deltaY: number, inverted = true): ReactWheelEvent {
  time += 10;
  return {
    deltaX: 0,
    deltaY,
    deltaMode: 0,
    timeStamp: time,
    target: document.body,
    nativeEvent: { webkitDirectionInvertedFromDevice: inverted },
  } as unknown as ReactWheelEvent;
}

function setup(visual: NotchState, enabled = true) {
  const open = vi.fn();
  const close = vi.fn();
  const hook = renderHook((props) => useSwipe(props), {
    initialProps: { enabled, visual, open, close },
  });
  const swipe = (deltaY: number, times = 4) =>
    act(() => {
      for (let i = 0; i < times; i += 1) hook.result.current(wheel(deltaY));
      time += 400; // the fingers rest
    });
  return { open, close, swipe, hook };
}

describe('useSwipe', () => {
  it('opens the panel on a swipe down over the closed notch, the pill and the peek', () => {
    for (const visual of ['collapsed', 'pill', 'peek'] as const) {
      const { open, close, swipe } = setup(visual);
      swipe(-12);
      expect(open, visual).toHaveBeenCalledTimes(1);
      expect(close, visual).not.toHaveBeenCalled();
    }
  });

  it('closes the open panel on a swipe up, and does not open it again on a swipe down', () => {
    const { open, close, swipe } = setup('expanded');
    swipe(-12);
    expect(open).not.toHaveBeenCalled();
    swipe(12);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a swipe the other way round, or over the island', () => {
    const closed = setup('collapsed');
    closed.swipe(12);
    expect(closed.open).not.toHaveBeenCalled();
    expect(closed.close).not.toHaveBeenCalled();
    const island = setup('island');
    island.swipe(-12);
    island.swipe(12);
    expect(island.open).not.toHaveBeenCalled();
    expect(island.close).not.toHaveBeenCalled();
  });

  it('does nothing while the setting is off, and follows it when it is turned on', () => {
    const { open, swipe, hook } = setup('collapsed', false);
    swipe(-12);
    expect(open).not.toHaveBeenCalled();
    hook.rerender({ enabled: true, visual: 'collapsed', open, close: vi.fn() });
    swipe(-12);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('reads the direction from the system setting', () => {
    const open = vi.fn();
    const { result } = renderHook(() =>
      useSwipe({ enabled: true, visual: 'collapsed', open, close: vi.fn() }),
    );
    act(() => {
      for (let i = 0; i < 4; i += 1) result.current(wheel(12, false)); // natural scrolling off: down is positive
    });
    expect(open).toHaveBeenCalledTimes(1);
  });
});
