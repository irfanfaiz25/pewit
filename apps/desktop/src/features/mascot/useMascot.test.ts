import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { MascotMode } from '@/lib/ipc/mascot';
import type { NowRow } from '@/lib/ipc/now';
import { HOLD_MS, MOMENT_MS, NOTICE_DELAY_MS, START_MARK_MS, START_QUIET_MS } from './mood';
import { tripMs } from './stroll';
import { QUIET_POLL_MS, WARMUP_MS, useMascot, useMascotMode } from './useMascot';

const NOON = new Date(2026, 11, 20, 12, 0, 0).getTime();

const row = (patch: Partial<NowRow>): NowRow => ({
  kind: 'agent_working',
  id: 's1',
  title: 'pewit',
  spaceId: null,
  date: null,
  time: null,
  agent: 'claude',
  count: null,
  ...patch,
});

interface Props {
  mode: MascotMode | null;
  rows: NowRow[];
  visible: boolean;
  reducedMotion: boolean;
  ready: boolean;
}

function setup(
  initial: Partial<Props> = {},
  options: { quiet?: boolean; fiveHour?: number | null; dice?: number } = {},
) {
  const preview: { play?: () => void } = {};
  const api = {
    quiet: vi.fn(() => Promise.resolve(options.quiet ?? false)),
    activity: vi.fn(() => Promise.resolve()),
    onPreview: vi.fn((callback: () => void) => {
      preview.play = callback;
      return Promise.resolve(() => {});
    }),
  };
  const readFiveHour = vi.fn(() => Promise.resolve(options.fiveHour ?? null));
  const props: Props = {
    mode: 'calm',
    rows: [],
    visible: true,
    reducedMotion: false,
    ready: true,
    ...initial,
  };
  const hook = renderHook(
    (p: Props) =>
      useMascot({
        api,
        mode: p.mode,
        rows: p.rows,
        urgent: 0,
        visible: p.visible,
        reducedMotion: p.reducedMotion,
        ready: p.ready,
        readFiveHour,
        now: () => Date.now(),
        // The same number every time: 0 is the earliest act and a preen; 0.1 is a stroll on Calm.
        random: () => options.dice ?? 0,
      }),
    { initialProps: props },
  );
  return { ...hook, api, readFiveHour, props, preview };
}

/** Lets the promises of the first look (quiet, 5 hour share) settle. */
const flush = () => act(async () => {});

/** Advances in small slices, so each step of a trip can plan the next one (they are set after a render). */
async function run(ms: number) {
  for (let left = ms; left > 0; left -= 50) {
    await act(async () => {
      vi.advanceTimersByTime(Math.min(50, left));
    });
  }
}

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
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current.moment).toBe('preen');
    await act(async () => {
      vi.advanceTimersByTime(MOMENT_MS.preen);
    });
    expect(result.current.moment).toBeNull();
  });

  it('strolls to the right side, stays there, and runs home when an agent starts', async () => {
    const { result, rerender, props } = setup({}, { dice: 0.1 });
    await flush();
    expect(result.current.at).toBe(0);
    // Calm with 0.1: the first act comes after 36 s and is a stroll.
    await act(async () => {
      vi.advanceTimersByTime(36_000);
    });
    expect(result.current.look).toBe('right');
    await run(tripMs('stroll') + 100);
    expect(result.current.at).toBe(1);
    expect(result.current.moveMs).toBe(0);
    // An agent appears: its badge needs the right side, so the bird runs home at once, with no badge meanwhile.
    rerender({ ...props, rows: [row({})] });
    expect(result.current.gait).toBe('dash');
    expect(result.current.at).toBe(0);
    expect(result.current.badge).toBeNull();
    await run(tripMs('home') + 100);
    expect(result.current.gait).toBe('stand');
    await run(HOLD_MS);
    expect(result.current.mood).toBe('working');
    expect(result.current.badge).toEqual({ kind: 'agent', agent: 'claude' });
  });

  it('shows the agent mark when one starts, then the working dots', async () => {
    const { result, rerender, props } = setup();
    await flush();
    rerender({ ...props, rows: [row({})] });
    await act(async () => {
      vi.advanceTimersByTime(HOLD_MS);
    });
    expect(result.current.moment).toBe('perk');
    expect(result.current.badge).toEqual({ kind: 'agent', agent: 'claude' });
    await act(async () => {
      vi.advanceTimersByTime(START_MARK_MS);
    });
    expect(result.current.badge).toEqual({ kind: 'working' });
  });

  it('follows a new state also when the clock is a millisecond short as the hold ends', async () => {
    const { result, rerender, props } = setup();
    await flush();
    rerender({ ...props, rows: [row({})] });
    await flush();
    vi.setSystemTime(Date.now() - 1);
    await run(HOLD_MS + 50);
    expect(result.current.mood).toBe('working');
  });

  it('plays every motion once for "Show me", and is back on its slot under Reduce Motion', async () => {
    const { result, rerender, props, preview } = setup({}, { dice: 0.99 });
    await flush();
    act(() => preview.play?.());
    await act(async () => {
      vi.advanceTimersByTime(0);
    });
    expect(result.current.moment).toBe('glance');
    // Far enough for the first stroll to have started.
    await run(14_000);
    expect(result.current.at).toBeGreaterThan(0);
    rerender({ ...props, reducedMotion: true });
    expect(result.current.at).toBe(0);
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
    // The island waits for the bird to greet the start in the pill.
    expect(api.activity).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(api.activity).toHaveBeenCalledWith('started', 'AIF (pro) started', 'site', 'AIF (pro)');
    rerender({ ...props, rows: [row({ kind: 'agent_done' })] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(api.activity).toHaveBeenLastCalledWith(
      'finished',
      'An agent finished',
      'Your turn',
      null,
    );
    expect(api.activity).toHaveBeenCalledTimes(2);
  });

  it('tells a new agent even while others are busy, and a short task that was never seen working', async () => {
    const { rerender, api, props } = setup();
    await flush();
    vi.setSystemTime(NOON + WARMUP_MS);
    const first = row({ id: 'a', title: 'site' });
    rerender({ ...props, rows: [first] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(api.activity).toHaveBeenLastCalledWith('started', 'Claude started', 'site', 'claude');
    // A second agent starts while the first is still working: this one was swallowed before.
    rerender({ ...props, rows: [first, row({ id: 'b', title: 'api', agent: 'codex' })] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(api.activity).toHaveBeenLastCalledWith('started', 'Codex started', 'api', 'codex');
    // Both finish; then a task appears as done without having been seen working (a short Codex task).
    const done = (id: string) => row({ id, kind: 'agent_done' });
    rerender({ ...props, rows: [done('a'), done('b')] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(api.activity).toHaveBeenLastCalledWith(
      'finished',
      '2 agents finished',
      'Your turn',
      null,
    );
    rerender({ ...props, rows: [done('a'), done('b'), done('c')] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(api.activity).toHaveBeenLastCalledWith(
      'finished',
      'An agent finished',
      'Your turn',
      null,
    );
    expect(api.activity).toHaveBeenCalledTimes(4);
  });

  it('says nothing while the list is unread or just after Pewit opens', async () => {
    const early = setup();
    await flush();
    // Only a few seconds after opening: the first pass over old logs is not news.
    early.rerender({ ...early.props, rows: [row({})] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(early.api.activity).not.toHaveBeenCalled();
    early.unmount();
    const unread = setup({ ready: false });
    await flush();
    vi.setSystemTime(NOON + WARMUP_MS);
    unread.rerender({ ...unread.props, rows: [row({})] });
    await act(async () => {
      vi.advanceTimersByTime(NOTICE_DELAY_MS);
    });
    expect(unread.api.activity).not.toHaveBeenCalled();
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
