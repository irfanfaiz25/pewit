import type { UsageSummary } from '@/lib/ipc/usage';
import { percentShare, windowShare, type WindowLevel } from './format';

/** What Home's cards say about agent usage (D-130): the 5 hour limit, today's tokens and the last week. */
export interface HomeUsage {
  /** 0 to 100 of the 5 hour window, or null when neither the plan nor a budget says how much it is. */
  percent: number | null;
  /** Whose limit it is, when more than one account reported one (the highest is shown); else null. */
  account: string | null;
  level: WindowLevel;
  /** Tokens counted in the last 5 hours (what the ring shows when there is no percentage). */
  usedFiveHour: number;
  tokensToday: number;
  /** The last 7 days, oldest first, today last; days with no use are 0. */
  days: number[];
}

/** The days of the spark line. */
export const SPARK_DAYS = 7;

/** One account's own 5 hour limit, as its tool reported it. */
export interface AccountLimit {
  /** "Claude" for the usual account, the folder's name for an added one (an APX profile), "Codex". */
  label: string;
  percent: number;
  resetsAt: number;
}

/** A Codex window counts as the 5 hour one only when Codex says it is 5 hours long (a free plan's is 30 days). */
const FIVE_HOUR_MINUTES = 300;

/**
 * Every account that reported a 5 hour limit that has not reset yet (the summary already drops expired ones): the
 * usual Claude account, each added log folder (an APX profile) and Codex. Pure.
 */
export function fiveHourAccounts(summary: UsageSummary): AccountLimit[] {
  const found: AccountLimit[] = [];
  const add = (label: string, limits: UsageSummary['limits'], needs300 = false) => {
    const window = limits?.fiveHour;
    if (!window) return;
    if (needs300 && window.windowMinutes !== FIVE_HOUR_MINUTES) return;
    found.push({ label, percent: window.usedPercent, resetsAt: window.resetsAt });
  };
  add('Claude', summary.limits);
  for (const source of summary.sourceLimits) add(source.source, source.limits);
  add('Codex', summary.codexLimits, true);
  return found;
}

/** The account closest to its limit, or null when no account reported one. */
export function highestFiveHour(summary: UsageSummary): AccountLimit | null {
  return fiveHourAccounts(summary).reduce<AccountLimit | null>(
    (top, next) => (top === null || next.percent > top.percent ? next : top),
    null,
  );
}

/**
 * Turns a summary of the last week into the cards' numbers (D-133). The 5 hour limit is the highest of every account's
 * own percentage, so the card warns before any of them runs out; its name is shown when more than one reported. Else a
 * budget the person set; else there is no percentage. `todayKey` is the local `YYYY-MM-DD`, passed in so the rule stays
 * pure.
 */
export function homeUsageOf(summary: UsageSummary, todayKey: string): HomeUsage {
  const accounts = fiveHourAccounts(summary);
  const top = highestFiveHour(summary);
  const share = top
    ? percentShare(top.percent)
    : windowShare(summary.fiveHour.used, summary.fiveHour.budget);
  const hasShare = top !== null || summary.fiveHour.budget > 0;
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
    account: top && accounts.length > 1 ? top.label : null,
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
