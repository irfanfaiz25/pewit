import { describe, expect, it } from 'vitest';
import type { Timer } from '@/lib/ipc/timer';
import { clockChangesIn, clockText, dialShare, elapsedMs, pillChangesIn, pillText } from './time';

const running = (over: Partial<Timer> = {}): Timer => ({
  kind: 'countdown',
  phase: 'focus',
  durationMs: 600_000,
  bankedMs: 0,
  runningSince: 1_000_000,
  ended: false,
  round: 1,
  todo: null,
  ...over,
});
const at = (ms: number) => 1_000_000 + ms;

describe('timer time', () => {
  it('counts a countdown down, a started second as a whole one, and stops at zero', () => {
    expect(clockText(running(), at(0))).toBe('10:00');
    expect(clockText(running(), at(1))).toBe('10:00');
    expect(clockText(running(), at(1_000))).toBe('9:59');
    expect(clockText(running(), at(900_000))).toBe('0:00');
  });

  it('counts a stopwatch up, into hours', () => {
    const watch = running({ kind: 'stopwatch', durationMs: null });
    expect(clockText(watch, at(3_729_900))).toBe('1:02:09');
    expect(elapsedMs(watch, at(-5_000))).toBe(0);
  });

  it('says whole minutes in the pill, and seconds only in the last minute', () => {
    expect(pillText(running(), at(1))).toBe('10m');
    expect(pillText(running(), at(539_000))).toBe('2m');
    expect(pillText(running(), at(540_000))).toBe('60s');
  });

  it('wakes the pill only when its label can change', () => {
    expect(pillChangesIn(running(), at(0))).toBe(60_000);
    expect(pillChangesIn(running(), at(20_000))).toBe(40_000);
    expect(pillChangesIn(running(), at(599_500))).toBe(500);
    expect(pillChangesIn(running(), at(600_000))).toBeNull();
    expect(clockChangesIn(running(), at(20_250))).toBe(750);
  });

  it('never ticks while paused', () => {
    const paused = running({ runningSince: null, bankedMs: 60_000 });
    expect(clockText(paused, at(500_000))).toBe('9:00');
    expect(pillChangesIn(paused, at(0))).toBeNull();
    expect(clockChangesIn(paused, at(0))).toBeNull();
  });
});

describe('dialShare', () => {
  const timer = (over: object) =>
    ({ durationMs: 100_000, bankedMs: 0, runningSince: null, ended: false, ...over }) as Timer;
  it('is the time left of a countdown, and the seconds of the minute of a stopwatch', () => {
    expect(dialShare(timer({ bankedMs: 25_000 }), 0)).toBe(0.75);
    expect(dialShare(timer({ durationMs: null, bankedMs: 75_000 }), 0)).toBe(0.25);
  });
  it('is full when the time is up, so that the end is seen', () => {
    expect(dialShare(timer({ bankedMs: 100_000, ended: true }), 0)).toBe(1);
  });
});
