import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotchApi, NotchLayout } from '@/lib/ipc/notch';
import { COLLAPSE_MS, PEEK_LEAVE_MS, SHRINK_ECHO_MS, useNotch } from './useNotch';

const layout: NotchLayout = {
  hasNotch: true,
  attached: false,
  ear: 14,
  collapsed: { x: 791, y: 0, width: 221, height: 38 },
  pill: { x: 727, y: 0, width: 336, height: 38 },
  peek: { x: 677, y: 0, width: 448, height: 40 },
  expanded: { x: 607, y: 0, width: 588, height: 530 },
  island: { x: 677, y: 0, width: 448, height: 90 },
  track: { x: 658, y: 0, width: 486, height: 112 },
  gap: 0,
  floatOffset: 0,
};

function fakeApi() {
  const calls: string[] = [];
  let pointer: (inside: boolean) => void = () => {};
  let toggle: () => void = () => {};
  let open: () => void = () => {};
  let relayout: (next: NotchLayout) => void = () => {};
  const api: NotchApi = {
    layout: () => Promise.resolve(layout),
    setState: (state) => {
      calls.push(state);
      return Promise.resolve();
    },
    setBody: () => Promise.resolve(),
    floatTo: () => Promise.resolve(),
    onPointer: (callback) => {
      pointer = callback;
      return Promise.resolve(() => {});
    },
    onMenuBar: () => Promise.resolve(() => {}),
    onLayoutChanged: (callback) => {
      relayout = callback;
      return Promise.resolve(() => {});
    },
    onToggle: (callback) => {
      toggle = callback;
      return Promise.resolve(() => {});
    },
    onFold: () => Promise.resolve(() => {}),
    onOpen: (callback) => {
      open = callback;
      return Promise.resolve(() => {});
    },
    reportVisible: () => Promise.resolve(37),
  };
  return {
    api,
    calls,
    pointer: (inside: boolean) => pointer(inside),
    toggle: () => toggle(),
    open: () => open(),
    relayout: (next: NotchLayout) => relayout(next),
  };
}

/** Lets the hook's one-frame wait (requestAnimationFrame) elapse under fake timers. */
const paint = () => vi.advanceTimersByTimeAsync(40);

async function setup() {
  const { api, calls, pointer, toggle, open, relayout } = fakeApi();
  const hook = renderHook(() => useNotch(api));
  await act(async () => {});
  return { ...hook, calls, pointer, toggle, open, relayout };
}

describe('useNotch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads the layout and starts collapsed', async () => {
    const { result } = await setup();
    expect(result.current.layout).toEqual(layout);
    expect(result.current.visual).toBe('collapsed');
  });

  it('takes a new layout when the displays change and puts the window in its current state there', async () => {
    const { result, calls, relayout } = await setup();
    const moved: NotchLayout = {
      ...layout,
      collapsed: { x: 1000, y: 0, width: 221, height: 38 },
    };
    await act(async () => relayout(moved));
    expect(result.current.layout).toEqual(moved);
    expect(calls).toEqual(['collapsed']);

    // Open: a later change keeps the panel open, at the new place.
    await act(async () => result.current.expand());
    await act(async () => {
      await paint();
    });
    calls.length = 0;
    await act(async () => relayout({ ...moved, expanded: { ...moved.expanded, x: 900 } }));
    expect(calls).toEqual(['expanded']);
  });

  it('grows the native window before showing the peek strip', async () => {
    const { result, calls } = await setup();
    await act(async () => result.current.onPointerEnter());
    await act(async () => {
      await paint();
    });
    expect(calls).toEqual(['peek']);
    expect(result.current.visual).toBe('peek');
  });

  it('grows the island on request and takes it back, but never over the open panel', async () => {
    const { api, calls } = fakeApi();
    const { result } = renderHook(() => useNotch(api));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => result.current.showIsland());
    await act(paint);
    expect(result.current.visual).toBe('island');
    expect(calls).toEqual(['island']);
    // Hovering the island does not turn it into the peek strip.
    act(() => result.current.onPointerEnter());
    expect(result.current.visual).toBe('island');

    act(() => result.current.hideIsland());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(COLLAPSE_MS);
    });
    expect(result.current.visual).toBe('collapsed');
    expect(calls).toEqual(['island', 'collapsed']);

    act(() => result.current.expand());
    await act(paint);
    act(() => result.current.showIsland());
    await act(paint);
    expect(result.current.visual).toBe('expanded');
    // Hiding an island that is not there leaves the open panel alone.
    act(() => result.current.hideIsland());
    await act(paint);
    expect(result.current.visual).toBe('expanded');
  });

  it('closes the peek after a short grace period when the pointer leaves', async () => {
    const { result, calls } = await setup();
    await act(async () => result.current.onPointerEnter());
    await act(async () => {
      await paint();
    });
    act(() => result.current.onPointerLeave());
    expect(result.current.visual).toBe('peek');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PEEK_LEAVE_MS);
    });
    expect(result.current.visual).toBe('collapsed');

    // The native window shrinks only after the shape has finished animating.
    expect(calls).toEqual(['peek']);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(COLLAPSE_MS);
    });
    expect(calls).toEqual(['peek', 'collapsed']);
  });

  describe('hover waits (D-109)', () => {
    async function withWaits(openDelayMs: number, closeDelayMs: number) {
      const { api, calls } = fakeApi();
      const hook = renderHook(() => useNotch(api, { openDelayMs, closeDelayMs }));
      await act(async () => {});
      return { ...hook, calls };
    }

    it('opens the peek only after the pointer rested for the open wait', async () => {
      const { result, calls } = await withWaits(300, 250);
      act(() => result.current.onPointerEnter());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(299);
      });
      expect(result.current.visual).toBe('collapsed');
      expect(calls).toEqual([]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      await act(paint);
      expect(result.current.visual).toBe('peek');
    });

    it('does not open when the pointer passes over the notch on its way', async () => {
      const { result, calls } = await withWaits(300, 250);
      act(() => result.current.onPointerEnter());
      act(() => result.current.onPointerLeave());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(result.current.visual).toBe('collapsed');
      expect(calls).toEqual([]);
    });

    it('closes the peek after the close wait', async () => {
      const { result } = await withWaits(100, 600);
      act(() => result.current.onPointerEnter());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      await act(paint);
      act(() => result.current.onPointerLeave());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(599);
      });
      expect(result.current.visual).toBe('peek');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(result.current.visual).toBe('collapsed');
    });

    it('a click opens the panel at once, and a pending peek does not follow it', async () => {
      const { result } = await withWaits(500, 250);
      act(() => result.current.onPointerEnter());
      act(() => result.current.expand());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });
      expect(result.current.visual).toBe('expanded');
    });
  });

  it('keeps the peek open when the pointer comes back in time', async () => {
    const { result } = await setup();
    await act(async () => result.current.onPointerEnter());
    await act(async () => {
      await paint();
    });
    act(() => result.current.onPointerLeave());
    act(() => result.current.onPointerEnter());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PEEK_LEAVE_MS * 2);
    });
    expect(result.current.visual).toBe('peek');
  });

  it('expands on click and does not collapse when the pointer leaves', async () => {
    const { result } = await setup();
    await act(async () => result.current.expand());
    await act(async () => {
      await paint();
    });
    expect(result.current.visual).toBe('expanded');

    act(() => result.current.onPointerLeave());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PEEK_LEAVE_MS * 2);
    });
    expect(result.current.visual).toBe('expanded');
  });

  it('collapses on Escape and on window blur', async () => {
    const { result } = await setup();
    await act(async () => result.current.expand());
    await act(async () => {
      await paint();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(result.current.visual).toBe('collapsed');

    await act(async () => result.current.expand());
    await act(async () => {
      await paint();
    });
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(result.current.visual).toBe('collapsed');
  });

  it('stays open under a question of macOS, and takes the keyboard back after it', async () => {
    const { api, calls } = fakeApi();
    const { result, rerender } = renderHook(({ holdOpen }) => useNotch(api, { holdOpen }), {
      initialProps: { holdOpen: false },
    });
    await act(async () => {});
    await act(async () => result.current.expand());
    rerender({ holdOpen: true });
    act(() => void window.dispatchEvent(new Event('blur')));
    expect(result.current.visual).toBe('expanded');
    expect(calls).toEqual(['expanded']);
    rerender({ holdOpen: false });
    expect(calls).toEqual(['expanded', 'expanded']);
    act(() => void window.dispatchEvent(new Event('blur')));
    expect(result.current.visual).toBe('collapsed');
  });

  it('grows the native window first, then the shape, and shrinks in the opposite order', async () => {
    const { result, calls } = await setup();
    expect([result.current.windowState, result.current.visual]).toEqual(['collapsed', 'collapsed']);

    await act(async () => result.current.onPointerEnter());
    expect(calls).toEqual(['peek']);
    expect([result.current.windowState, result.current.visual]).toEqual(['peek', 'peek']);

    // Shrinking: the shape goes first, the native window follows once the animation is done.
    act(() => result.current.collapse());
    expect([result.current.windowState, result.current.visual]).toEqual(['peek', 'collapsed']);
    expect(calls).toEqual(['peek']);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(COLLAPSE_MS);
    });
    expect([result.current.windowState, result.current.visual]).toEqual(['collapsed', 'collapsed']);
    expect(calls).toEqual(['peek', 'collapsed']);
  });

  it('reacts to native pointer events (enter peeks, exit closes)', async () => {
    const { result, calls, pointer } = await setup();
    await act(async () => pointer(true));
    await act(async () => {
      await paint();
    });
    expect(result.current.visual).toBe('peek');

    act(() => pointer(false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PEEK_LEAVE_MS + COLLAPSE_MS);
    });
    expect(result.current.visual).toBe('collapsed');
    expect(calls).toEqual(['peek', 'collapsed']);
  });

  it('does not peek again after Escape while the pointer still rests on the notch', async () => {
    const { result, pointer } = await setup();
    await act(async () => pointer(true));
    await act(async () => {
      await paint();
    });
    await act(async () => result.current.expand());
    await act(async () => {
      await paint();
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(COLLAPSE_MS);
    });
    expect(result.current.visual).toBe('collapsed');

    // The window shrank under the pointer, which re-enters: it must stay closed.
    await act(async () => pointer(true));
    await act(async () => {
      await paint();
    });
    expect(result.current.visual).toBe('collapsed');

    // Once the echo window has passed and the pointer comes back, hover works again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHRINK_ECHO_MS);
    });
    act(() => pointer(false));
    await act(async () => pointer(true));
    await act(async () => {
      await paint();
    });
    expect(result.current.visual).toBe('peek');
  });

  it('opens on the global shortcut, closes on the next one, and reports the latency once', async () => {
    const { result, toggle, calls } = await setup();

    await act(async () => toggle());
    expect(result.current.visual).toBe('expanded');
    expect(calls).toEqual(['expanded']);
    await act(async () => {
      await paint();
    });
    expect(result.current.shortcutMs).toBe(37);

    act(() => toggle());
    expect(result.current.visual).toBe('collapsed');
  });

  it('opens on a Dock click and stays open on the next one', async () => {
    const { result, open } = await setup();
    await act(async () => open());
    expect(result.current.visual).toBe('expanded');
    await act(async () => open());
    expect(result.current.visual).toBe('expanded');
  });

  it('does not report a latency when the panel was opened by a click', async () => {
    const { result } = await setup();
    await act(async () => result.current.expand());
    await act(async () => {
      await paint();
    });
    expect(result.current.shortcutMs).toBeNull();
  });

  it('ignores a stale grow when a newer transition started', async () => {
    const { api, calls } = fakeApi();
    let release: () => void = () => {};
    api.setState = (state) => {
      calls.push(state);
      return state === 'expanded'
        ? new Promise<void>((resolve) => {
            release = resolve;
          })
        : Promise.resolve();
    };
    const { result } = renderHook(() => useNotch(api));
    await act(async () => {});

    act(() => result.current.expand()); // resize in flight
    await act(async () => result.current.onPointerEnter()); // would peek, but already expanding
    act(() => result.current.collapse());
    await act(async () => release());
    expect(result.current.visual).toBe('collapsed');
  });

  describe('the pill (D-107)', () => {
    const settle = async () => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(COLLAPSE_MS + 60);
      });
    };

    it('grows to the pill while something needs the person, and back to the notch when it does not', async () => {
      const { api, calls } = fakeApi();
      const { result, rerender } = renderHook(({ pill }) => useNotch(api, { pill }), {
        initialProps: { pill: false },
      });
      await act(async () => {});
      expect(result.current.visual).toBe('collapsed');
      calls.length = 0;

      rerender({ pill: true });
      await settle();
      expect(calls).toEqual(['pill']);
      expect(result.current.visual).toBe('pill');

      rerender({ pill: false });
      await settle();
      expect(calls).toEqual(['pill', 'collapsed']);
      expect(result.current.visual).toBe('collapsed');
    });

    it('opens a peek from the pill and returns to the pill, not the plain notch', async () => {
      const { api, calls, pointer } = fakeApi();
      const { result } = renderHook(() => useNotch(api, { pill: true }));
      await act(async () => {});
      await settle();
      expect(result.current.visual).toBe('pill');
      calls.length = 0;

      await act(async () => pointer(true));
      await settle();
      expect(result.current.visual).toBe('peek');
      await act(async () => pointer(false));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(PEEK_LEAVE_MS + COLLAPSE_MS + 60);
      });
      expect(calls).toEqual(['peek', 'pill']);
      expect(result.current.visual).toBe('pill');
    });

    it('closes the panel back to the pill, and keeps the panel open when the need goes', async () => {
      const { api, calls } = fakeApi();
      const { result, rerender } = renderHook(({ pill }) => useNotch(api, { pill }), {
        initialProps: { pill: true },
      });
      await act(async () => {});
      await settle();
      await act(async () => result.current.expand());
      await settle();
      expect(result.current.visual).toBe('expanded');

      rerender({ pill: false });
      await settle();
      // Open stays open; it rests as the plain notch when it closes.
      expect(result.current.visual).toBe('expanded');
      calls.length = 0;
      await act(async () => result.current.collapse());
      await settle();
      expect(calls).toEqual(['collapsed']);
      expect(result.current.visual).toBe('collapsed');
    });
  });

  it('rests as the peek while the screen is recorded, wherever the pointer goes', async () => {
    const { api, pointer } = fakeApi();
    const hook = renderHook(({ recording }) => useNotch(api, { recording, pill: true }), {
      initialProps: { recording: false },
    });
    await act(async () => {});
    await act(async () => vi.advanceTimersByTimeAsync(COLLAPSE_MS * 2));
    expect(hook.result.current.visual).toBe('pill');
    hook.rerender({ recording: true });
    await act(async () => {});
    expect(hook.result.current.visual).toBe('peek');
    act(() => pointer(true));
    act(() => pointer(false));
    await act(async () => vi.advanceTimersByTimeAsync(PEEK_LEAVE_MS * 2));
    expect(hook.result.current.visual).toBe('peek');
    await act(async () => hook.result.current.expand());
    await act(async () => hook.result.current.collapse());
    expect(hook.result.current.visual).toBe('peek');
    hook.rerender({ recording: false });
    await act(async () => vi.advanceTimersByTimeAsync(COLLAPSE_MS * 2));
    expect(hook.result.current.visual).toBe('pill');
  });
});
