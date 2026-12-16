import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StickyApi, StickyInfo } from '@/lib/ipc/sticky';
import { KEYBOARD_RESIZE_STEP, nextSize, resizeTarget, useSticky } from './useSticky';

const info: StickyInfo = {
  pinned: true,
  size: 'normal',
  width: 360,
  height: 480,
  minWidth: 300,
  minHeight: 320,
  maxWidth: 720,
  maxHeight: 900,
};

function fakeApi(overrides: Partial<StickyApi> = {}) {
  let shown: () => void = () => {};
  let sizeChanged: (size: StickyInfo['size']) => void = () => {};
  let size: [number, number] = [info.width, info.height];
  let mode: StickyInfo['size'] = 'normal';
  const api: StickyApi = {
    state: () => Promise.resolve({ ...info, size: mode }),
    resize: (width, height) => {
      size = [width, height];
      return Promise.resolve(size);
    },
    // Like the native side: report the size that is currently applied.
    settle: () => Promise.resolve(size),
    setPinned: (pinned) => Promise.resolve(pinned),
    setSize: (next) => {
      mode = next;
      return Promise.resolve(next);
    },
    onSize: (callback) => {
      sizeChanged = callback;
      return Promise.resolve(() => {});
    },
    hide: () => Promise.resolve(),
    show: () => Promise.resolve(),
    onShown: (callback) => {
      shown = callback;
      return Promise.resolve(() => {});
    },
    reportVisible: () => Promise.resolve(41),
    ...overrides,
  };
  return {
    api,
    shown: () => shown(),
    /** The native side changed the size by itself (a Dock click). */
    nativeSize: (next: StickyInfo['size']) => {
      mode = next;
      sizeChanged(next);
    },
  };
}

async function setup(overrides: Partial<StickyApi> = {}) {
  const fake = fakeApi(overrides);
  const hook = renderHook(() => useSticky(fake.api));
  await act(async () => {});
  return { ...hook, ...fake };
}

function keyEvent(key: string) {
  return { key, preventDefault: vi.fn() } as never;
}

describe('resizeTarget', () => {
  it('adds the pointer movement to the starting size', () => {
    expect(
      resizeTarget({ width: 360, height: 480 }, { x: 100, y: 100 }, { x: 140, y: 90 }),
    ).toEqual({
      width: 400,
      height: 470,
    });
  });
});

describe('nextSize', () => {
  it('goes to the pressed size, and back to normal when pressed again', () => {
    expect(nextSize('normal', 'collapsed')).toBe('collapsed');
    expect(nextSize('collapsed', 'collapsed')).toBe('normal');
    expect(nextSize('expanded', 'collapsed')).toBe('collapsed');
    expect(nextSize('normal', 'expanded')).toBe('expanded');
    expect(nextSize('expanded', 'expanded')).toBe('normal');
  });
});

describe('useSticky', () => {
  it('collapses and unfolds, and expands and restores, with the buttons and the keys', async () => {
    const { result, api } = await setup();
    const setSize = vi.spyOn(api, 'setSize');

    await act(async () => result.current.toggleCollapsed());
    expect(setSize).toHaveBeenLastCalledWith('collapsed');
    expect(result.current.info?.size).toBe('collapsed');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'm', metaKey: true, shiftKey: true }),
      );
    });
    expect(setSize).toHaveBeenLastCalledWith('normal');

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'F', metaKey: true, shiftKey: true }),
      );
    });
    expect(setSize).toHaveBeenLastCalledWith('expanded');

    // Without Shift it is not ours (Cmd+F is search in the page).
    setSize.mockClear();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', metaKey: true }));
    });
    expect(setSize).not.toHaveBeenCalled();
  });

  it('goes back to the old size when the native side refuses', async () => {
    const setSize = vi.fn(() => Promise.reject(new Error('gone')));
    const { result } = await setup({ setSize });
    await act(async () => result.current.toggleExpanded());
    expect(result.current.info?.size).toBe('normal');
  });

  it('follows a size the native side set by itself', async () => {
    const { result, nativeSize } = await setup();
    await act(async () => result.current.toggleCollapsed());
    expect(result.current.info?.size).toBe('collapsed');
    await act(async () => nativeSize('normal'));
    expect(result.current.info?.size).toBe('normal');
  });

  it('loads the state from the native side', async () => {
    const { result } = await setup();
    expect(result.current.info).toEqual(info);
    expect(result.current.focused).toBe(true);
  });

  it('follows the window focus', async () => {
    const { result } = await setup();
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.focused).toBe(false);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.focused).toBe(true);
  });

  it('hides on Escape', async () => {
    const hide = vi.fn(() => Promise.resolve());
    await setup({ hide });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(hide).toHaveBeenCalledOnce();
  });

  it('toggles the pin right away and takes it back if the native side fails', async () => {
    const setPinned = vi.fn(() => Promise.reject(new Error('nope')));
    const { result } = await setup({ setPinned });

    await act(async () => result.current.togglePinned());
    expect(setPinned).toHaveBeenCalledWith(false);
    expect(result.current.info?.pinned).toBe(true);
  });

  it('keeps the pin change when the native side accepts it', async () => {
    const { result } = await setup();
    await act(async () => result.current.togglePinned());
    expect(result.current.info?.pinned).toBe(false);
  });

  it('resizes with the arrow keys and uses the size the native side applied', async () => {
    let applied: [number, number] = [360, 480];
    const resize = vi.fn((width: number, height: number): Promise<[number, number]> => {
      applied = [Math.min(width, 380), height];
      return Promise.resolve(applied);
    });
    const { result } = await setup({ resize, settle: () => Promise.resolve(applied) });

    await act(async () => result.current.gripProps.onKeyDown(keyEvent('ArrowRight')));
    expect(resize).toHaveBeenCalledWith(360 + KEYBOARD_RESIZE_STEP, 480);
    expect(result.current.info?.width).toBe(376);

    await act(async () => result.current.gripProps.onKeyDown(keyEvent('ArrowDown')));
    expect(resize).toHaveBeenLastCalledWith(376, 480 + KEYBOARD_RESIZE_STEP);
  });

  it('ignores keys that are not arrows', async () => {
    const resize = vi.fn(() => Promise.resolve([0, 0] as [number, number]));
    const { result } = await setup({ resize });
    await act(async () => result.current.gripProps.onKeyDown(keyEvent('a')));
    expect(resize).not.toHaveBeenCalled();
  });

  it('sends only the latest size while a resize is still in flight', async () => {
    const sizes: number[] = [];
    let release: (() => void) | undefined;
    const resize = vi.fn((width: number, height: number) => {
      sizes.push(width);
      return new Promise<[number, number]>((resolve) => {
        release = () => resolve([width, height]);
      });
    });
    const { result } = await setup({ resize });

    act(() => result.current.gripProps.onKeyDown(keyEvent('ArrowRight'))); // goes out at once
    act(() => result.current.gripProps.onKeyDown(keyEvent('ArrowRight'))); // waits
    act(() => result.current.gripProps.onKeyDown(keyEvent('ArrowRight'))); // replaces the waiting one
    expect(sizes).toHaveLength(1);

    await act(async () => release?.());
    await act(async () => release?.());
    expect(sizes).toHaveLength(2);
    expect(sizes[1]).toBe(info.width + KEYBOARD_RESIZE_STEP);
  });

  it('settles the panel on the screen after a keyboard resize and uses the final size', async () => {
    const settle = vi.fn((): Promise<[number, number]> => Promise.resolve([400, 500]));
    const { result } = await setup({ settle });
    await act(async () => result.current.gripProps.onKeyDown(keyEvent('ArrowRight')));
    expect(settle).toHaveBeenCalledOnce();
    expect(result.current.info).toMatchObject({ width: 400, height: 500 });
  });

  it('reports the latency once the shortcut has shown the panel', async () => {
    vi.useFakeTimers();
    try {
      const { result, shown } = await setup();
      act(() => shown());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(40);
      });
      expect(result.current.shortcutMs).toBe(41);
    } finally {
      vi.useRealTimers();
    }
  });
});
