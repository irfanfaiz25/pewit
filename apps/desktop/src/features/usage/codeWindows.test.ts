import { describe, expect, it } from 'vitest';
import { limitsOf, tokensPerTick, windowsOf } from './codeWindows';
import { NOW, summary } from './fixtures';

const HOUR = 3_600_000;

describe('windowsOf', () => {
  const limits = {
    fiveHour: { usedPercent: 62, resetsAt: NOW + 1.6 * HOUR, windowMinutes: null },
    sevenDay: { usedPercent: 38, resetsAt: NOW + 76 * HOUR, windowMinutes: null },
    updatedAt: NOW,
  };

  it('says how each limit runs against the clock', () => {
    const data = summary({ limits });
    const [five, seven] = windowsOf(data, limitsOf(data, null), NOW);
    expect(five).toMatchObject({ percent: 62, tone: 'watch', resetsIn: 1.6 * HOUR, projected: 91 });
    expect(five.clock).toBeCloseTo(0.68);
    expect(seven).toMatchObject({ percent: 38, tone: 'ok', projected: 69 });
  });

  it('has no reset, clock or pace for a budget', () => {
    const data = summary();
    expect(windowsOf(data, limitsOf(data, null), NOW)[0]).toMatchObject({
      percent: 85,
      resetsIn: null,
      clock: null,
      projected: null,
    });
  });

  it('shows only what a chosen account reported', () => {
    const data = summary({
      codexLimits: {
        fiveHour: null,
        sevenDay: { usedPercent: 3, resetsAt: NOW + 24 * HOUR, windowMinutes: 43_200 },
        updatedAt: NOW,
      },
    });
    const windows = windowsOf(data, limitsOf(data, 'Codex'), NOW);
    expect(windows).toHaveLength(1);
    expect(windows[0].name).toEqual({ key: 'days', count: 30 });
  });
});

describe('tokensPerTick', () => {
  it('is the smallest round number that lets the largest group fit', () => {
    expect(tokensPerTick(1_200_000, 48)).toBe(25_000);
    expect(tokensPerTick(1_210_000, 48)).toBe(50_000);
    expect(tokensPerTick(9_000, 48)).toBe(200);
    expect(tokensPerTick(40, 48)).toBe(1);
    expect(tokensPerTick(0, 48)).toBe(1);
  });
});
