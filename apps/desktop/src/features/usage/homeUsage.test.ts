import { describe, expect, it } from 'vitest';
import { NOW, summary } from './fixtures';
import { fiveHourAccounts, highestFiveHour, homeUsageOf } from './homeUsage';

describe('Home usage numbers', () => {
  it("takes the plan's own 5 hour percentage first, then a budget, then none", () => {
    const plan = summary({
      limits: {
        fiveHour: { usedPercent: 7.4, resetsAt: NOW, windowMinutes: null },
        sevenDay: null,
        updatedAt: NOW,
      },
    });
    expect(homeUsageOf(plan, NOW)).toMatchObject({ percent: 7, level: 'ok' });
    // No plan numbers: the budget the person set (85 000 of 100 000).
    expect(homeUsageOf(summary(), NOW)).toMatchObject({ percent: 85, level: 'warn' });
    const none = summary({ fiveHour: { budget: 0, used: 4_200, freesAt: null } });
    expect(homeUsageOf(none, NOW)).toMatchObject({
      percent: null,
      level: 'none',
      usedFiveHour: 4_200,
    });
  });

  it('says when the 5 hour window starts again and how far both clocks are', () => {
    const usage = homeUsageOf(
      summary({
        limits: {
          fiveHour: { usedPercent: 62, resetsAt: NOW + 75 * 60_000, windowMinutes: null },
          sevenDay: { usedPercent: 38, resetsAt: NOW + 84 * 3_600_000, windowMinutes: null },
          updatedAt: NOW,
        },
      }),
      NOW,
    );
    expect(usage).toMatchObject({
      percent: 62,
      week: 38,
      label: 'Claude',
      resetsIn: 75 * 60_000,
      clock: 0.75,
      weekClock: 0.5,
    });
  });

  it('knows no clock for a budget, and no week without one', () => {
    expect(homeUsageOf(summary(), NOW)).toMatchObject({
      label: null,
      resetsAt: null,
      resetsIn: null,
      clock: null,
      week: null,
    });
    const both = summary({ sevenDay: { budget: 400, used: 100, freesAt: null } });
    expect(homeUsageOf(both, NOW).week).toBe(25);
  });

  const limits = (percent: number, minutes: number | null = null) => ({
    fiveHour: { usedPercent: percent, resetsAt: NOW, windowMinutes: minutes },
    sevenDay: null,
    updatedAt: NOW,
  });

  it('shows the account closest to its limit, and names it when several reported', () => {
    const many = summary({
      limits: limits(7),
      sourceLimits: [
        { source: 'AIF', limits: limits(99) },
        { source: 'IT 2', limits: null },
      ],
      codexLimits: limits(40, 300),
    });
    expect(fiveHourAccounts(many).map((a) => a.label)).toEqual(['Claude', 'AIF', 'Codex']);
    expect(highestFiveHour(many)).toMatchObject({ label: 'AIF', percent: 99 });
    expect(homeUsageOf(many, NOW)).toMatchObject({
      percent: 99,
      account: 'AIF',
      level: 'warn',
    });
    // One account only: no name is needed.
    expect(homeUsageOf(summary({ limits: limits(7) }), NOW)).toMatchObject({
      percent: 7,
      account: null,
    });
  });

  it("leaves out a Codex window that is not 5 hours long (a free plan's is 30 days)", () => {
    const free = summary({ limits: limits(7), codexLimits: limits(90, 43_200) });
    expect(fiveHourAccounts(free).map((a) => a.label)).toEqual(['Claude']);
    expect(homeUsageOf(free, NOW).percent).toBe(7);
    expect(
      highestFiveHour(summary({ fiveHour: { budget: 0, used: 0, freesAt: null } })),
    ).toBeNull();
  });
});
