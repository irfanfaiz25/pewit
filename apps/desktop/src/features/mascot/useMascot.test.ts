import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { MascotMode } from '@/lib/ipc/mascot';
import type { NowRow } from '@/lib/ipc/now';
import { HOLD_MS, START_QUIET_MS } from './mood';
import { QUIET_POLL_MS, useMascot, useMascotMode } from './useMascot';

const NOON = new Date(2026, 11, 20, 12, 0, 0).getTime();

const row = (patch: Partial<NowRow>): NowRow => ({
  kind: 'agent_working',
  id: 's1',
  title: 'pewit',
  spaceId: null,
  date: null,
  time: null,
  agent: 'claude',
  ...patch,
});

interface Props {
  mode: MascotMode | null;
  rows: NowRow[];
  visible: boolean;
  reducedMotion: boolean;
}

function setup(
  initial: Partial<Props> = {},
  options: { quiet?: boolean; fiveHour?: number | null } = {},
) {
  const api = {
    quiet: vi.fn(() => Promise.resolve(options.quiet ?? false)),
    activity: vi.fn(() => Promise.resolve()),
  };
  const readFiveHour = vi.fn(() => Promise.resolve(options.fiveHour ?? null));
  const props: Props = { mode: 'calm', rows: [], visible: true, reducedMotion: false, ...initial };
  const hook = renderHook(
    (p: Props) =>
      useMascot({
        api,
        mode: p.mode,
        rows: p.rows,
        urgent: 0,
        visible: p.visible,
        reducedMotion: p.reducedMotion,
        readFiveHour,
        now: () => Date.now(),
        // Always the earliest moment, and always a blink.
        random: () => 0,
      }),
    { initialProps: props },
  );
  return { ...hook, api, readFiveHour, props };
}

/** Lets the promises of the first look (quiet, 5 hour share) settle. */
const flush = () => act(async () => {});

describe('useMascot', () => {
  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOON);
    await i18n.changeLanguage('en');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays away while off or unknown, and asks nothing of the Mac', async () => {
    for (const mode of ['off', null] as const) {
      const { result, api, readFiveHour, unmount } = setup({ mode });
      await flush();
      expect(result.current.on).toBe(false);
      expect(api.quiet).not.toHaveBeenCalled();
      expect(readFiveHour).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('plays a short idle moment after a calm wait, then holds still again', async () => {
    const { result } = setup();
    await flush();
    expect(result.current.mood).toBe('idle');
    expect(result.current.moment).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(result.current.moment).toBe('blink');
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.moment).toBeNull();
  });

  it('pecks once an agent has worked for the hold time, and only draws the pose under Reduce Motion', async () => {
    const { result, rerender, props } = setup();
    await flush();
    rerender({ ...props, rows: [row({})] });
    expect(result.current.mood).toBe('idle');
    await act(async () => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(result.current.mood).toBe('working');
    expect(result.current.loop).toBe('peck');
    rerender({ ...props, rows: [row({})], reducedMotion: true });
    expect(result.current.still).toBe(true);
    expect(result.current.loop).toBeNull();
  });

  it('holds still while the Mac asks for quiet or the bird cannot be seen', async () => {
    const quiet = setup({}, { quiet: true });
    await flush();
    expect(quiet.result.current.still).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(QUIET_POLL_MS);
    });
    expect(quiet.api.quiet).toHaveBeenCalledTimes(2);
    quiet.unmount();

    const hidden = setup({ visible: false });
    await flush();
    expect(hidden.result.current.still).toBe(true);
    expect(hidden.api.quiet).not.toHaveBeenCalled();
  });

  it('tells the island when work starts after a quiet minute and when the last agent finishes', async () => {
    const { rerender, api, props } = setup();
    await flush();
    vi.setSystemTime(NOON + START_QUIET_MS);
    rerender({ ...props, rows: [row({ agent: 'AIF (pro)', title: 'site' })] });
    await flush();
    expect(api.activity).toHaveBeenCalledWith('AIF (pro) started', 'site');
    rerender({ ...props, rows: [row({ kind: 'agent_done' })] });
    await flush();
    expect(api.activity).toHaveBeenLastCalledWith('An agent finished', 'Your turn');
    expect(api.activity).toHaveBeenCalledTimes(2);
  });

  it('sweats while the 5 hour window is nearly used', async () => {
    const { result } = setup({}, { fiveHour: 95 });
    await flush();
    expect(result.current.sweat).toBe(true);
  });
});

describe('useMascotMode', () => {
  it('is unknown until read, then follows Settings', async () => {
    let changed: ((mode: MascotMode) => void) | undefined;
    const api = {
      get: vi.fn(() => Promise.resolve<MascotMode>('lively')),
      onChanged: vi.fn((callback: (mode: MascotMode) => void) => {
        changed = callback;
        return Promise.resolve(() => {});
      }),
    };
    const { result } = renderHook(() => useMascotMode(api));
    expect(result.current).toBeNull();
    await act(async () => {});
    expect(result.current).toBe('lively');
    act(() => changed?.('off'));
    expect(result.current).toBe('off');
  });
});
