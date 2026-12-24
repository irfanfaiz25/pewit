import type { LimitWindow, UsageSummary } from '@/lib/ipc/usage';
import { percentShare, windowShare, type WindowLevel } from './format';
import { clockShare, FIVE_HOUR_MINUTES, SEVEN_DAY_MINUTES } from './pace';

/** What Home's dial says about agent usage (D-130, D-148): the 5 hour limit, the 7 day one and when it resets. */
export interface HomeUsage {
  /** 0 to 100 of the 5 hour window, or null when neither the plan nor a budget says how much it is. */
  percent: number | null;
  /** The same for the 7 day window of the same account (or budget). */
  week: number | null;
  /** Whose limit it is ("Claude", an APX profile, "Codex"); null for a budget or no limit. */
  label: string | null;
  /** `label`, only when more than one account reported one (the highest is shown). */
  account: string | null;
  level: WindowLevel;
  /** When the 5 hour window starts again (ms), and how long that was away when it was read; null when not known. */
  resetsAt: number | null;
  resetsIn: number | null;
  /** How much of each window's time has gone by, 0 to 1; null when it is not known. */
  clock: number | null;
  weekClock: number | null;
  /** Tokens counted in the last 5 hours (what the dial says when there is no percentage). */
  usedFiveHour: number;
}

/** One account's own 5 hour limit, as its tool reported it. */
export interface AccountLimit {
  /** "Claude" for the usual account, the folder's name for an added one (an APX profile), "Codex". */
  label: string;
  percent: number;
  resetsAt: number;
  /** The 7 day window of the same account, when it reported one. */
  week: LimitWindow | null;
}

/**
 * Every account that reported a 5 hour limit that has not reset yet (the summary already drops expired ones): the
 * usual Claude account, each added log folder (an APX profile) and Codex. A Codex window counts only when Codex says
 * it is 5 hours long (a free plan's is 30 days). Pure.
 */
export function fiveHourAccounts(summary: UsageSummary): AccountLimit[] {
  const found: AccountLimit[] = [];
  const add = (label: string, limits: UsageSummary['limits'], only5h = false) => {
    const window = limits?.fiveHour;
    if (!window) return;
    if (only5h && window.windowMinutes !== FIVE_HOUR_MINUTES) return;
    found.push({
      label,
      percent: window.usedPercent,
      resetsAt: window.resetsAt,
      week: limits?.sevenDay ?? null,
    });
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
 * Turns a summary into the dial's numbers (D-133). The 5 hour limit is the highest of every account's own percentage,
 * so the dial warns before any of them runs out; its name is shown when more than one reported. Else a budget the
 * person set; else there is no percentage.
 */
export function homeUsageOf(summary: UsageSummary, now: number): HomeUsage {
  const accounts = fiveHourAccounts(summary);
  const top = highestFiveHour(summary);
  const share = top
    ? percentShare(top.percent)
    : windowShare(summary.fiveHour.used, summary.fiveHour.budget);
  const hasShare = top !== null || summary.fiveHour.budget > 0;
  const { used, budget } = summary.sevenDay;
  const week = top
    ? top.week && percentShare(top.week.usedPercent).percent
    : budget > 0
      ? windowShare(used, budget).percent
      : null;
  return {
    percent: hasShare ? share.percent : null,
    week,
    label: top?.label ?? null,
    account: top && accounts.length > 1 ? top.label : null,
    level: hasShare ? share.level : 'none',
    resetsAt: top?.resetsAt ?? null,
    resetsIn: top ? Math.max(0, top.resetsAt - now) : null,
    clock: top ? clockShare(top.resetsAt, FIVE_HOUR_MINUTES, now) : null,
    weekClock: top?.week ? clockShare(top.week.resetsAt, SEVEN_DAY_MINUTES, now) : null,
    usedFiveHour: summary.fiveHour.used,
  };
}
