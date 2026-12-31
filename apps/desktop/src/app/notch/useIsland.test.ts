import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IslandApi, IslandKind, IslandMessage } from '@/lib/ipc/island';
import { HOVER_GRACE_MS, useIsland } from './useIsland';

const message = (id: number, kind: IslandKind = 'copied', stayMs = 2000): IslandMessage => ({
  id,
  kind,
  title: `m${id}`,
  detail: '',
  agent: null,
  findingId: null,
  prayer: null,
  ask: null,
  meeting: null,
  ramadan: null,
  later: false,
  reminderId: kind === 'reminder' ? 'r1' : null,
  stayMs,
});

function setup({
  panelOpen = false,
  waiting = null as IslandMessage | null,
  renew = (message: IslandMessage): IslandMessage | null => message,
} = {}) {
  let send: (next: IslandMessage) => void = () => {};
  let pointer: (inside: boolean) => void = () => {};
  const api = {
    show: vi.fn(() => Promise.resolve()),
    ready: vi.fn(() => Promise.resolve(waiting)),
    finished: vi.fn(() => Promise.resolve()),
    onShow: vi.fn((callback: (next: IslandMessage) => void) => {
      send = callback;
      return Promise.resolve(() => {});
    }),
  } satisfies IslandApi;
  const onPointer = vi.fn((callback: (inside: boolean) => void) => {
    pointer = callback;
    return Promise.resolve(() => {});
  });
  const show = vi.fn();
  const hide = vi.fn();
  const hook = renderHook(
    ({ open }: { open: boolean }) =>
      useIsland({ api, onPointer, panelOpen: open, show, hide, renew }),
    { initialProps: { open: panelOpen } },
  );
  return {
    ...hook,
    api,
    show,
    hide,
    send: (next: IslandMessage) => act(() => send(next)),
    pointer: (inside: boolean) => act(() => pointer(inside)),
  };
}

const settle = () => act(async () => {});

describe('useIsland', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a message for its own time, then says it is done and shrinks', async () => {
    const { result, api, show, hide, send } = setup();
    await settle();
    send(message(1, 'copied', 2000));
    expect(result.current.message?.id).toBe(1);
    expect(show).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(api.finished).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(api.finished).toHaveBeenCalledWith(1);
    expect(result.current.message).toBeNull();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('does not shrink when the next message came with the answer', async () => {
    const { result, api, hide, send } = setup();
    await settle();
    send(message(1));
    api.finished.mockImplementationOnce(() => {
      send(message(2, 'update'));
      return Promise.resolve();
    });
    act(() => result.current.done());
    await settle();
    expect(result.current.message?.id).toBe(2);
    expect(hide).not.toHaveBeenCalled();
  });

  it('keeps the message while the pointer is on it, and a little after it leaves', async () => {
    const { result, api, send, pointer } = setup();
    await settle();
    send(message(1, 'reminder', 1000));
    pointer(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.message?.id).toBe(1);
    pointer(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HOVER_GRACE_MS);
    });
    expect(api.finished).toHaveBeenCalledWith(1);
  });

  it('while the panel is open, leaves reminders to the panel and holds anything else', async () => {
    const { result, api, show, send, rerender } = setup({ panelOpen: true });
    await settle();
    send(message(1, 'reminder'));
    expect(api.finished).toHaveBeenCalledWith(1);
    send(message(2, 'agent'));
    expect(result.current.message).toBeNull();
    expect(show).not.toHaveBeenCalled();

    rerender({ open: false });
    expect(result.current.message?.id).toBe(2);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('drops a message that waited for the panel to close and is over by then', async () => {
    const { result, api, show, send, rerender } = setup({ panelOpen: true, renew: () => null });
    await settle();
    send(message(1, 'findings_ready'));
    rerender({ open: false });
    expect(show).not.toHaveBeenCalled();
    expect(result.current.message).toBeNull();
    expect(api.finished).toHaveBeenCalledWith(1);
  });

  it('takes a message that was sent before the page listened', async () => {
    const { result } = setup({ waiting: message(7, 'reminder') });
    await settle();
    expect(result.current.message?.id).toBe(7);
  });

  it('keeps the shape when a click opens the panel from the island', async () => {
    const { result, api, hide, send } = setup();
    await settle();
    send(message(1, 'checkin'));
    act(() => result.current.done({ keepShape: true }));
    await settle();
    expect(api.finished).toHaveBeenCalledWith(1);
    expect(hide).not.toHaveBeenCalled();
  });
});
