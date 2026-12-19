import { render } from '@testing-library/react';
import { useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DockBox } from '@/lib/ipc/notch';
import { useDockZone } from './useDockZone';

const setDock = vi.fn((box: DockBox | null) => {
  void box;
  return Promise.resolve();
});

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

function Harness({ open, empty = false }: { open: boolean; empty?: boolean }) {
  const holder = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  useDockZone({ setDock }, open, holder, dock);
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
    expect(setDock).toHaveBeenCalledWith({ x: 134, y: 446, width: 300, height: 48 });
    rerender(<Harness open={false} />);
    expect(setDock).toHaveBeenLastCalledWith(null);
  });

  it('does not report a dock that has no size yet', () => {
    render(<Harness open empty />);
    expect(setDock).not.toHaveBeenCalledWith(expect.objectContaining({ width: 0 }));
  });
});
