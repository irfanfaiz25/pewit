import type {
  ClaudeLimits,
  LimitWindow,
  UsageSessionView,
  UsageSummary,
  UsageWindow,
} from '@/lib/ipc/usage';
import { gaugeTone, percentShare, windowShare, type GaugeTone, type WindowLevel } from './format';
import { clockShare, FIVE_HOUR_MINUTES, projectedPercent, SEVEN_DAY_MINUTES } from './pace';

/** What the Code tab says about each limit, and which account it is about (D-122, D-123, D-126), as pure rules. */

const CLAUDE = 'Claude';
export const CODEX = 'Codex';

/** Where a session came from: the name of an added log folder, else the agent itself. */
export function originOf(session: UsageSessionView): string {
  if (session.source) return session.source;
  return session.provider === 'codex' ? CODEX : CLAUDE;
}

/** Every place the numbers can come from, the usual Claude first and Codex last. */
export function originsOf(sessions: UsageSessionView[], summary: UsageSummary | null): string[] {
  const found = new Set(sessions.map(originOf));
  for (const entry of summary?.sourceLimits ?? []) found.add(entry.source);
  const rank = (name: string) => (name === CLAUDE ? 0 : name === CODEX ? 2 : 1);
  return [...found].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export interface LimitsOfOrigin {
  limits: ClaudeLimits | null;
  /** One account is chosen: never fall back to the budget, which counts every source together. */
  only: boolean;
}

/** What was reported for one origin: its own account. All (null) uses the usual Claude account. */
export function limitsOf(summary: UsageSummary, origin: string | null): LimitsOfOrigin {
  if (origin === null) return { limits: summary.limits, only: false };
  if (origin === CLAUDE) return { limits: summary.limits, only: true };
  if (origin === CODEX) return { limits: summary.codexLimits, only: true };
  const entry = summary.sourceLimits.find((e) => e.source === origin);
  return { limits: entry?.limits ?? null, only: true };
}

/** How a window is named: by the length the agent reports, else by its slot. */
export type WindowName =
  { key: 'fiveHour' | 'sevenDay' } | { key: 'days' | 'hours'; count: number };

function nameOf(slot: 'fiveHour' | 'sevenDay', minutes: number | null | undefined): WindowName {
  if (!minutes) return { key: slot };
  if (minutes === FIVE_HOUR_MINUTES) return { key: 'fiveHour' };
  if (minutes === SEVEN_DAY_MINUTES) return { key: 'sevenDay' };
  if (minutes % 1440 === 0) return { key: 'days', count: minutes / 1440 };
  return { key: 'hours', count: Math.max(1, Math.round(minutes / 60)) };
}

/** What a window says: its share, how to read it, and how it runs against the clock. */
export interface WindowInfo {
  slot: 'fiveHour' | 'sevenDay';
  name: WindowName;
  used: number;
  budget: number;
  fraction: number;
  level: WindowLevel;
  percent: number;
  tone: GaugeTone;
  /** Ms to the plan's reset; null for the person's own budget, which has none. */
  resetsIn: number | null;
  /** How much of the window's time has gone by; null when not known. */
  clock: number | null;
  /** The percentage at the reset at this pace; null when it cannot be said. */
  projected: number | null;
}

function infoOf(
  slot: WindowInfo['slot'],
  share: UsageWindow,
  limit: LimitWindow | null | undefined,
  now: number,
): WindowInfo {
  const usual = slot === 'fiveHour' ? FIVE_HOUR_MINUTES : SEVEN_DAY_MINUTES;
  const { fraction, level, percent } = limit
    ? percentShare(limit.usedPercent)
    : windowShare(share.used, share.budget);
  return {
    slot,
    name: nameOf(slot, limit?.windowMinutes),
    used: share.used,
    budget: share.budget,
    fraction,
    level,
    percent,
    tone: gaugeTone(percent, level),
    resetsIn: limit ? Math.max(0, limit.resetsAt - now) : null,
    clock: limit ? clockShare(limit.resetsAt, limit.windowMinutes ?? usual, now) : null,
    projected: limit ? projectedPercent(limit, usual, now) : null,
  };
}

/**
 * The windows to show, the shorter one first. A chosen account never borrows the budget for a window it did not report;
 * All keeps the budget as the fallback.
 */
export function windowsOf(
  summary: UsageSummary,
  account: LimitsOfOrigin,
  now: number,
): [WindowInfo, ...WindowInfo[]] {
  const five = account.limits?.fiveHour;
  const seven = account.limits?.sevenDay;
  const first = infoOf('fiveHour', summary.fiveHour, five, now);
  const second = infoOf('sevenDay', summary.sevenDay, seven, now);
  if (!account.only || (five && seven)) return [first, second];
  return five ? [first] : [second];
}

/** How many tokens one tick stands for, so that the largest group fits in `ticks`: a round number people can read. */
export function tokensPerTick(largest: number, ticks: number): number {
  const least = Math.max(1, largest / ticks);
  const power = 10 ** Math.floor(Math.log10(least));
  const step = [1, 2, 2.5, 5, 10].find((nice) => nice * power >= least) ?? 10;
  return Math.max(1, step * power);
}
