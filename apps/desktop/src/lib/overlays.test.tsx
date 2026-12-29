import { act, render, renderHook } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { useOverlay, useOverlayReach } from './overlays';

function Menu({ open = true }: { open?: boolean }) {
  useOverlay(open);
  return null;
}
function Bar({ bottom }: { bottom: number }) {
  const bar = useRef<HTMLDivElement>(null);
  useOverlay(true, bar);
  return (
    <div
      ref={(node) => {
        bar.current = node;
        if (node) node.getBoundingClientRect = () => ({ bottom }) as DOMRect;
      }}
    />
  );
}

describe('overlays', () => {
  it('says how far down something hangs, until the last one is gone', () => {
    const { result } = renderHook(() => useOverlayReach());
    expect(result.current).toBe(0);
    const bar = render(<Bar bottom={210} />);
    expect(result.current).toBe(210);
    bar.rerender(<Bar bottom={340} />);
    expect(result.current).toBe(340);
    const menu = render(<Menu />);
    expect(result.current).toBe(Infinity);
    menu.rerender(<Menu open={false} />);
    expect(result.current).toBe(340);
    act(() => bar.unmount());
    expect(result.current).toBe(0);
    menu.unmount();
  });

  it('keeps two menus apart', () => {
    const { result } = renderHook(() => useOverlayReach());
    const first = render(<Menu />);
    const second = render(<Menu />);
    act(() => first.unmount());
    expect(result.current).toBe(Infinity);
    act(() => second.unmount());
    expect(result.current).toBe(0);
  });
});
