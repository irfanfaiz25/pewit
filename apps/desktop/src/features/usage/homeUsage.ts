import type { UsageSummary } from '@/lib/ipc/usage';
import { percentShare, windowShare, type WindowLevel } from './format';

/** What Home's cards say about agent usage (D-130): the 5 hour limit, today's tokens and the last week. */
export interface HomeUsage {
  /** 0 to 100 of the 5 hour window, or null when neither the plan nor a budget says how much it is. */
  percent: number | null;
  level: WindowLevel;
  /** Tokens counted in the last 5 hours (what the ring shows when there is no percentage). */
  usedFiveHour: number;
  tokensToday: number;
  /** The last 7 days, oldest first, today last; days with no use are 0. */
  days: number[];
}

/** The days of the spark line. */
export const SPARK_DAYS = 7;

/**
 * Turns a summary of the last week into the cards' numbers. The plan's own 5 hour percentage wins (the usual Claude
 * account, or Codex's primary window); else a budget the person set; else there is no percentage. `todayKey` is the
 * local `YYYY-MM-DD`, passed in so the rule stays pure.
 */
export function homeUsageOf(summary: UsageSummary, todayKey: string): HomeUsage {
  const plan = summary.limits?.fiveHour ?? null;
  const share = plan
    ? percentShare(plan.usedPercent)
    : windowShare(summary.fiveHour.used, summary.fiveHour.budget);
  const hasShare = plan !== null || summary.fiveHour.budget > 0;
  const recent = summary.byDay.slice(-SPARK_DAYS).map((day) => ({
    day: day.day,
    tokens: day.budgetTokens,
  }));
  const days = [
    ...Array<number>(Math.max(0, SPARK_DAYS - recent.length)).fill(0),
    ...recent.map((entry) => entry.tokens),
  ];
  const today = recent.find((entry) => entry.day === todayKey);
  return {
    percent: hasShare ? share.percent : null,
    level: hasShare ? share.level : 'none',
    usedFiveHour: summary.fiveHour.used,
    tokensToday: today?.tokens ?? 0,
    days,
  };
}

/** Local `YYYY-MM-DD` of a time. */
export function localDayKey(at: number): string {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
