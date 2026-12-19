import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DockBox } from '@/lib/ipc/notch';
import { SHRINK_WAIT_MS, useDockZone, type DockFit } from './useDockZone';

const setDock = vi.fn((box: DockBox | null, body?: number | null) => {
  void box;
  void body;
  return Promise.resolve();
});

const api = { setDock };

/** jsdom has no layout, so the offsets are given by hand. */
function define(
  node: HTMLElement,
  box: { left: number; top: number; width: number; height: number },
) {
  Object.defineProperties(node, {
    offsetLeft: { value: box.left, configurable: true },
    offsetTop: { value: box.top, configurable: true },
    offsetWidth: { value: box.width, configurable: true },
    offsetHeight: { value: box.height, configurable: true },
  });
}

function Harness({ open, empty = false, fit }: { open: boolean; empty?: boolean; fit?: DockFit }) {
  const holder = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  useDockZone(api, open, holder, dock, fit);
  return (
    <div
      ref={(node) => {
        holder.current = node;
        if (node) define(node, { left: 14, top: 440, width: 640, height: 60 });
      }}
    >
      <div
        ref={(node) => {
          dock.current = node;
          if (node) define(node, { left: 120, top: 6, width: empty ? 0 : 300, height: 48 });
        }}
      />
    </div>
  );
}

describe('useDockZone', () => {
  beforeEach(() => setDock.mockClear());

  it('says nothing while the panel is closed', () => {
    render(<Harness open={false} />);
    expect(setDock).not.toHaveBeenCalled();
  });

  it('reports the dock in the window coordinates when the panel opens, and null when it closes', () => {
    const { rerender } = render(<Harness open />);
    expect(setDock).toHaveBeenCalledTimes(1);
    expect(setDock).toHaveBeenCalledWith({ x: 134, y: 446, width: 300, height: 48 }, null);
    rerender(<Harness open={false} />);
    expect(setDock).toHaveBeenLastCalledWith(null);
  });

  it('does not report a dock that has no size yet', () => {
    render(<Harness open empty />);
    expect(setDock).not.toHaveBeenCalledWith(expect.objectContaining({ width: 0 }));
  });

  describe('when the body follows the tab (D-115)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('takes the lift off the dock and passes the body height', () => {
      render(<Harness open fit={{ lift: 100, body: 340 }} />);
      expect(setDock).toHaveBeenCalledWith({ x: 134, y: 346, width: 300, height: 48 }, 340);
    });

    it('reports a taller body at once and a shorter one after the shape has shrunk', () => {
      const { rerender } = render(<Harness open fit={{ lift: 100, body: 340 }} />);
      setDock.mockClear();
      rerender(<Harness open fit={{ lift: 0, body: null }} />);
      expect(setDock).toHaveBeenLastCalledWith({ x: 134, y: 446, width: 300, height: 48 }, null);
      setDock.mockClear();
      rerender(<Harness open fit={{ lift: 100, body: 340 }} />);
      expect(setDock).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(SHRINK_WAIT_MS);
      });
      expect(setDock).toHaveBeenLastCalledWith({ x: 134, y: 346, width: 300, height: 48 }, 340);
    });
  });
});
