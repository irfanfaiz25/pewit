import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GlassMotion, GlassShape, NotchGlassApi } from '@/lib/ipc/notchGlass';
import { GLASS_HOLD_MS, GLASS_WAIT_MS, useGlass } from './useGlass';

const closed: GlassShape = { width: 220, height: 38, radius: 14, topRadius: 0 };
const open: GlassShape = { width: 640, height: 460, radius: 34, topRadius: 0 };
const low: GlassShape = { ...open, height: 300 };

interface Props {
  open: boolean;
  target: GlassShape;
  motion: GlassMotion;
}
const CLOSED: Props = { open: false, target: closed, motion: 'collapse' };
const OPEN: Props = { open: true, target: open, motion: 'expand' };

function setup(on: boolean | Promise<boolean>) {
  let changed: (on: boolean) => void = () => {};
  const shape = vi.fn<NotchGlassApi['shape']>(() => Promise.resolve());
  const api: NotchGlassApi = {
    get: () => Promise.resolve(on),
    shape,
    onChanged: (callback) => {
      changed = callback;
      return Promise.resolve(() => {});
    },
  };
  const hook = renderHook((props: Props) => useGlass(api, props), { initialProps: CLOSED });
  return { ...hook, shape, change: (value: boolean) => act(() => changed(value)) };
}

/** Lets the answer of the native side in, then `ms` pass. */
const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

describe('useGlass', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts hidden, and a growing shape is drawn at once', async () => {
    const { result, rerender, shape } = setup(true);
    await pass(0);
    expect(shape).toHaveBeenCalledWith(null, 'none');
    expect(result.current).toEqual({ shape: closed, glass: false });
    rerender(OPEN);
    expect(result.current).toEqual({ shape: open, glass: true });
    expect(shape).toHaveBeenLastCalledWith(open, 'expand');
  });

  it('asks the native side first when the shape shrinks, and draws it a frame later', async () => {
    const { result, rerender, shape } = setup(true);
    await pass(0);
    rerender(OPEN);
    rerender({ ...OPEN, target: low });
    expect(shape).toHaveBeenLastCalledWith(low, 'expand');
    expect(result.current.shape).toEqual(open);
    await pass(0);
    expect(result.current.shape).toEqual(open);
    await pass(17);
    expect(result.current.shape).toEqual(low);
    expect(shape).toHaveBeenCalledTimes(3);
  });

  it('does not wait forever for the native side', async () => {
    const { result, rerender, shape } = setup(true);
    await pass(0);
    rerender(OPEN);
    shape.mockImplementation(() => new Promise(() => {}));
    rerender(CLOSED);
    await pass(GLASS_WAIT_MS + 40);
    expect(result.current.shape).toEqual(closed);
  });

  it('opens again at once when it was about to close', async () => {
    const { result, rerender } = setup(true);
    await pass(0);
    rerender(OPEN);
    rerender(CLOSED);
    rerender(OPEN);
    await pass(GLASS_HOLD_MS * 2);
    expect(result.current).toEqual({ shape: open, glass: true });
  });

  it('turns black and hides the glass once the panel has folded', async () => {
    const { result, rerender, shape } = setup(true);
    await pass(0);
    rerender(OPEN);
    rerender(CLOSED);
    await pass(GLASS_HOLD_MS - 10);
    expect(result.current.glass).toBe(true);
    await pass(20);
    expect(result.current.glass).toBe(false);
    expect(shape).toHaveBeenLastCalledWith(null, 'none');
  });

  it('believes a change over a first answer that comes after it', async () => {
    let answer: (on: boolean) => void = () => {};
    const { result, rerender, change } = setup(new Promise((resolve) => (answer = resolve)));
    change(false);
    await act(async () => answer(true));
    rerender(OPEN);
    expect(result.current.glass).toBe(false);
  });

  it('is solid and waits for nothing when the glass is off, also from one moment to the next', async () => {
    const { result, rerender, shape, change } = setup(false);
    await pass(0);
    rerender(OPEN);
    rerender({ ...OPEN, target: low });
    expect(result.current).toEqual({ shape: low, glass: false });
    expect(shape).toHaveBeenCalledTimes(1);
    change(true);
    expect(result.current.glass).toBe(true);
    expect(shape).toHaveBeenLastCalledWith(low, 'expand');
    change(false);
    expect(result.current.glass).toBe(false);
  });
});
