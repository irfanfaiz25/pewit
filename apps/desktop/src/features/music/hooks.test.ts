import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicAction } from '@/lib/ipc/music';
import { aState, aTrack, fakeMusicApi } from '@/test/music';
import { useLinger } from './useLinger';
import { RECHECK_MS, useMusic } from './useMusic';
import { usePlayhead } from './usePlayhead';

const settle = () => act(async () => {});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useMusic', () => {
  it('reads what plays, follows changes, and shows nothing while the module is off', async () => {
    const { api, push } = fakeMusicApi(aState());
    const { result } = renderHook(() => useMusic(api, { withArt: false }));
    expect(result.current.track).toBeNull();
    await settle();
    expect(result.current.track?.title).toBe('Evening Porch');
    act(() => push(aState({ prefs: { enabled: false, style: 'aura', announce: true } })));
    expect(result.current.track).toBeNull();
    expect(api.art).not.toHaveBeenCalled();
  });

  it('shows a press at once, then asks the player what is true', async () => {
    const { api } = fakeMusicApi(aState());
    const { result } = renderHook(() => useMusic(api, { withArt: false }));
    await settle();
    await act(async () => void result.current.act({ do: 'play_pause' }));
    expect(result.current.track?.playing).toBe(false);
    // The player never stopped: its own word wins.
    await act(async () => vi.advanceTimersByTime(RECHECK_MS));
    expect(result.current.track?.playing).toBe(true);
  });

  it('takes a press back when the player did not take it', async () => {
    const { api } = fakeMusicApi(aState());
    api.act.mockRejectedValueOnce(new Error('gone'));
    const { result } = renderHook(() => useMusic(api, { withArt: false }));
    await settle();
    let taken: boolean | undefined;
    await act(async () => {
      taken = await result.current.act({ do: 'play_pause' });
    });
    expect(taken).toBe(false);
    expect(result.current.track?.playing).toBe(true);
  });

  it('keeps the picture while a better one of the same track loads, never one of another track', async () => {
    const { api, push } = fakeMusicApi(aState({ track: aTrack({ artId: 'a' }) }));
    const { result } = renderHook(() => useMusic(api, { withArt: true }));
    await settle();
    expect(result.current.art).toContain('base64,a');
    let answer: (url: string | null) => void = () => {};
    api.art.mockImplementation(() => new Promise((done) => (answer = done)));
    act(() => push(aState({ track: aTrack({ artId: 'b' }) })));
    expect(result.current.art).toContain('base64,a');
    const late = answer;
    act(() => push(aState({ track: aTrack({ id: 't2', artId: 'c' }) })));
    expect(result.current.art).toBeNull();
    // The answer about the track before comes too late to count.
    await act(async () => late('data:late'));
    expect(result.current.art).toBeNull();
  });

  it('says when a choice could not be saved, and shows the stored one', async () => {
    const { api } = fakeMusicApi(aState());
    api.set.mockRejectedValueOnce(new Error('disk'));
    const { result } = renderHook(() => useMusic(api, { withArt: false }));
    await settle();
    const tape = { enabled: true, style: 'tape', announce: true } as const;
    await act(async () => result.current.setPrefs(tape));
    expect(result.current.failed).toBe(true);
    expect(result.current.state?.prefs.style).toBe('aura');
    await act(async () => result.current.setPrefs(tape));
    expect(result.current.failed).toBe(false);
    expect(result.current.state?.prefs.style).toBe('tape');
  });
});

describe('useLinger', () => {
  it('stays on through a short gap and goes off after a long one', () => {
    const { result, rerender } = renderHook(({ on }) => useLinger(on, 4000), {
      initialProps: { on: false },
    });
    expect(result.current).toBe(false);
    rerender({ on: true });
    expect(result.current).toBe(true);
    rerender({ on: false });
    act(() => vi.advanceTimersByTime(3000));
    rerender({ on: true });
    rerender({ on: false });
    act(() => vi.advanceTimersByTime(3999));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(false);
  });
});

describe('usePlayhead', () => {
  it('moves while seen, and nothing ticks while hidden or paused', () => {
    const track = aTrack({ positionMs: 0 });
    const press = vi.fn(() => Promise.resolve(true));
    const { result, rerender } = renderHook(
      ({ active, now }) => usePlayhead(now, press, { active, everyMs: 250 }),
      { initialProps: { active: true, now: track } },
    );
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.positionMs).toBe(1000);
    rerender({ active: false, now: track });
    expect(vi.getTimerCount()).toBe(0);
    rerender({ active: true, now: track });
    act(() => vi.advanceTimersByTime(0));
    rerender({ active: true, now: { ...track, playing: false } });
    act(() => vi.advanceTimersByTime(0));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('holds the place asked for until the player answers the newest move', async () => {
    const answers: ((taken: boolean) => void)[] = [];
    const press = vi.fn((action: MusicAction) => {
      void action;
      return new Promise<boolean>((done) => answers.push(done));
    });
    const { result } = renderHook(() =>
      usePlayhead(aTrack({ playing: false }), press, { active: true, everyMs: 250 }),
    );
    act(() => result.current.preview(80_000));
    expect(result.current.positionMs).toBe(80_000);
    expect(press).not.toHaveBeenCalled();
    act(() => result.current.seek(90_000.4));
    act(() => result.current.seek(120_000));
    expect(press.mock.calls.map(([action]) => action)).toEqual([
      { do: 'seek', ms: 90_000 },
      { do: 'seek', ms: 120_000 },
    ]);
    await act(async () => answers[0]?.(true));
    expect(result.current.positionMs).toBe(120_000);
    await act(async () => answers[1]?.(false));
    // Not taken: back to where the player says it is.
    expect(result.current.positionMs).toBe(50_000);
  });
});
