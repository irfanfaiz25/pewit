import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { ClaudeLinkView } from './generated/ClaudeLinkView';
import type { UsageBudgets } from './generated/UsageBudgets';
import type { UsageSessionView } from './generated/UsageSessionView';
import type { UsageStatus } from './generated/UsageStatus';
import type { UsageSummary } from './generated/UsageSummary';

export type { ClaudeLimits } from './generated/ClaudeLimits';
export type { ClaudeLinkView } from './generated/ClaudeLinkView';
export type { Counters } from './generated/Counters';
export type { LimitWindow } from './generated/LimitWindow';
export type { LinkState } from './generated/LinkState';
export type { Provider } from './generated/Provider';
export type { UsageBudgets } from './generated/UsageBudgets';
export type { UsageDay } from './generated/UsageDay';
export type { UsageGroup } from './generated/UsageGroup';
export type { UsageSessionView } from './generated/UsageSessionView';
export type { UsageStatus } from './generated/UsageStatus';
export type { UsageSummary } from './generated/UsageSummary';
export type { UsageWindow } from './generated/UsageWindow';

/**
 * Agent usage (Phase 17, D-103, D-117): counts read from Claude Code and Codex logs on this Mac. Off until the
 * person turns it on; turning it off deletes everything it stored. Times are milliseconds since the epoch.
 */
export interface UsageApi {
  enabledGet(): Promise<boolean>;
  enabledSet(enabled: boolean): Promise<void>;
  budgetsGet(): Promise<UsageBudgets>;
  budgetsSet(budgets: UsageBudgets): Promise<UsageBudgets>;
  /** Sums for `[from, to)` and the rolling 5 hour and 7 day windows now. */
  summary(from: number, to: number): Promise<UsageSummary>;
  sessions(limit?: number): Promise<UsageSessionView[]>;
  status(): Promise<UsageStatus>;
  /** Forgets every count and reads the logs again from the start. */
  rescan(): Promise<void>;
  /** Where "Exact limits from Claude Code" stands, and the line turning it on adds to Claude Code's settings. */
  claudeLinkGet(): Promise<ClaudeLinkView>;
  /** Adds or removes that one line (Pewit never touches a status line of the person's own). */
  claudeLinkSet(enabled: boolean): Promise<ClaudeLinkView>;
  /** Called after a pass of the reader counted something new (the logs changed). */
  onChanged(callback: () => void): Promise<UnlistenFn>;
}

export const tauriUsageApi: UsageApi = {
  enabledGet: () => invoke('usage_enabled_get'),
  enabledSet: (enabled) => invoke('usage_enabled_set', { enabled }),
  budgetsGet: () => invoke('usage_budgets_get'),
  budgetsSet: (budgets) => invoke('usage_budgets_set', { budgets }),
  summary: (from, to) => invoke('usage_summary', { from, to }),
  sessions: (limit) => invoke('usage_sessions', { limit }),
  status: () => invoke('usage_status'),
  rescan: () => invoke('usage_rescan'),
  claudeLinkGet: () => invoke('usage_claude_link_get'),
  claudeLinkSet: (enabled) => invoke('usage_claude_link_set', { enabled }),
  onChanged: (callback) => listen('usage:changed', () => callback()),
};
