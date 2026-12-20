import { vi } from 'vitest';
import type { ClaudeLinkView, UsageSessionView, UsageStatus, UsageSummary } from '@/lib/ipc/usage';
import type { ClaudeLink } from './useClaudeLink';
import type { Sources } from './useSources';
import type { Usage } from './useUsage';

export const counts = {
  messages: 0,
  turns: 0,
  toolSteps: 0,
  subAgentMessages: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  cacheWrite1hTokens: 0,
  thinkingTokens: 0,
  otherTokens: 0,
  webSearches: 0,
  webFetches: 0,
  thinkingMs: 0,
};

export const NOW = 1_800_000_000_000;

export function summary(patch: Partial<UsageSummary> = {}): UsageSummary {
  return {
    from: 0,
    to: NOW,
    total: { ...counts, messages: 12, toolSteps: 4, thinkingMs: 65_000 },
    budgetTokens: 12_400,
    cacheHitRatio: 0.9,
    byProvider: [],
    byModel: [
      { name: 'opus', provider: 'claude', counts, budgetTokens: 10_000 },
      { name: 'sonnet', provider: 'claude', counts, budgetTokens: 2_400 },
    ],
    byFolder: [
      { name: 'pewit', provider: null, counts, budgetTokens: 9_000 },
      { name: 'site', provider: null, counts, budgetTokens: 3_400 },
    ],
    byDay: [],
    fiveHour: { budget: 100_000, used: 85_000, freesAt: NOW + 1000 },
    sevenDay: { budget: 0, used: 2_000_000, freesAt: null },
    limits: null,
    sourceLimits: [],
    codexLimits: null,
    ...patch,
  };
}

export function session(patch: Partial<UsageSessionView> = {}): UsageSessionView {
  return {
    provider: 'claude',
    sessionId: 's1',
    folder: 'pewit',
    model: 'opus',
    client: 'cli',
    clientVersion: '2.0',
    firstAt: NOW - 3_600_000,
    lastAt: NOW - 5 * 60_000,
    lastStop: 'end_turn',
    openTurn: false,
    state: 'done',
    source: '',
    counts,
    budgetTokens: 100,
    reportedCostUsd: null,
    linesAdded: null,
    linesRemoved: null,
    apiMs: null,
    toolMs: null,
    ...patch,
  };
}

export function status(patch: Partial<UsageStatus> = {}): UsageStatus {
  return {
    enabled: true,
    buckets: 3,
    sessions: 2,
    files: 4,
    lastReadAt: NOW - 60_000,
    denied: false,
    reading: false,
    ...patch,
  };
}

export function usage(patch: Partial<Usage> = {}): Usage {
  return {
    enabled: true,
    status: status(),
    budgets: { fiveHour: 100_000, sevenDay: 0 },
    summary: summary(),
    sessions: [session(), session({ sessionId: 's2', state: 'waiting', folder: 'site' })],
    now: NOW,
    failed: false,
    busy: false,
    setEnabled: () => Promise.resolve(),
    setBudgets: () => Promise.resolve(true),
    rescan: () => Promise.resolve(),
    reload: () => {},
    ...patch,
  };
}

export function linkView(patch: Partial<ClaudeLinkView> = {}): ClaudeLinkView {
  return {
    state: 'off',
    line: '"statusLine": { "type": "command", "command": "\\"/App/pewit-mcp\\" statusline --out \\"/d/l.json\\"" }',
    settingsPath: '~/.claude/settings.json',
    backupPath: '~/.claude/settings.json.pewit-backup',
    ...patch,
  };
}

export function link(patch: Partial<ClaudeLink> = {}): ClaudeLink {
  return {
    view: linkView(),
    busy: false,
    failed: false,
    stuck: false,
    set: () => Promise.resolve(),
    ...patch,
  };
}

export function sources(patch: Partial<Sources> = {}): Sources {
  return {
    list: [],
    busy: false,
    failed: false,
    noneFound: false,
    add: vi.fn(() => Promise.resolve()),
    addProfiles: vi.fn(() => Promise.resolve()),
    rename: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
    ...patch,
  };
}
