import { describe, expect, it } from 'vitest';
import { counts, NOW, summary } from './fixtures';
import { fiveHourAccounts, highestFiveHour, homeUsageOf, localDayKey } from './homeUsage';

const day = (key: string, tokens: number) => ({ day: key, counts, budgetTokens: tokens });

describe('Home usage numbers', () => {
  it("takes the plan's own 5 hour percentage first, then a budget, then none", () => {
    const plan = summary({
      limits: {
        fiveHour: { usedPercent: 7.4, resetsAt: NOW, windowMinutes: null },
        sevenDay: null,
        updatedAt: NOW,
      },
    });
    expect(homeUsageOf(plan, '2026-12-20')).toMatchObject({ percent: 7, level: 'ok' });
    // No plan numbers: the budget the person set (85 000 of 100 000).
    expect(homeUsageOf(summary(), '2026-12-20')).toMatchObject({ percent: 85, level: 'warn' });
    const none = summary({ fiveHour: { budget: 0, used: 4_200, freesAt: null } });
    expect(homeUsageOf(none, '2026-12-20')).toMatchObject({
      percent: null,
      level: 'none',
      usedFiveHour: 4_200,
    });
  });

  it('counts the tokens of today and pads the last week with empty days', () => {
    const week = summary({
      byDay: [day('2026-12-19', 500), day('2026-12-20', 1_200)],
    });
    const usage = homeUsageOf(week, '2026-12-20');
    expect(usage.tokensToday).toBe(1_200);
    expect(usage.days).toEqual([0, 0, 0, 0, 0, 500, 1_200]);
    // Today missing from the list (nothing used yet): zero, and the week is still shown.
    expect(homeUsageOf(week, '2026-12-21').tokensToday).toBe(0);
    expect(homeUsageOf(summary(), '2026-12-20').days).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('keeps only the last 7 days', () => {
    const many = summary({
      byDay: Array.from({ length: 10 }, (_, i) =>
        day(`2026-12-${String(11 + i).padStart(2, '0')}`, i + 1),
      ),
    });
    expect(homeUsageOf(many, '2026-12-20').days).toEqual([4, 5, 6, 7, 8, 9, 10]);
  });

  it('writes a local day as YYYY-MM-DD', () => {
    expect(localDayKey(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05');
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
    expect(homeUsageOf(many, '2026-12-20')).toMatchObject({
      percent: 99,
      account: 'AIF',
      level: 'warn',
    });
    // One account only: no name is needed.
    expect(homeUsageOf(summary({ limits: limits(7) }), '2026-12-20')).toMatchObject({
      percent: 7,
      account: null,
    });
  });

  it("leaves out a Codex window that is not 5 hours long (a free plan's is 30 days)", () => {
    const free = summary({ limits: limits(7), codexLimits: limits(90, 43_200) });
    expect(fiveHourAccounts(free).map((a) => a.label)).toEqual(['Claude']);
    expect(homeUsageOf(free, '2026-12-20').percent).toBe(7);
    expect(
      highestFiveHour(summary({ fiveHour: { budget: 0, used: 0, freesAt: null } })),
    ).toBeNull();
  });
});
