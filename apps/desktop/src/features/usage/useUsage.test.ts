import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UsageApi, UsageSource, UsageStatus, UsageSummary } from '@/lib/ipc/usage';
import { useUsage } from './useUsage';

const counts = {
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
const window_ = { budget: 0, used: 0, freesAt: null };
const summary = (): UsageSummary => ({
  from: 0,
  to: 1,
  total: counts,
  budgetTokens: 0,
  cacheHitRatio: null,
  byProvider: [],
  byModel: [],
  byFolder: [],
  byDay: [],
  fiveHour: window_,
  sevenDay: window_,
  limits: null,
  sourceLimits: [],
  codexLimits: null,
});
const status = (patch: Partial<UsageStatus> = {}): UsageStatus => ({
  enabled: true,
  buckets: 1,
  sessions: 1,
  files: 1,
  lastReadAt: 1,
  denied: false,
  reading: false,
  ...patch,
});

const link = {
  state: 'off' as const,
  line: '"statusLine": {}',
  settingsPath: '~/.claude/settings.json',
  backupPath: '~/.claude/settings.json.pewit-backup',
};

function fakeApi(enabled: boolean) {
  const api = {
    on: enabled,
    enabledGet: vi.fn(() => Promise.resolve(api.on)),
    enabledSet: vi.fn((next: boolean) => {
      api.on = next;
      return Promise.resolve();
    }),
    budgetsGet: vi.fn(() => Promise.resolve({ fiveHour: 0, sevenDay: 0 })),
    budgetsSet: vi.fn((b: { fiveHour: number; sevenDay: number }) => Promise.resolve(b)),
    summary: vi.fn(() => Promise.resolve(summary())),
    sessions: vi.fn(() => Promise.resolve([])),
    status: vi.fn(() => Promise.resolve(status())),
    rescan: vi.fn(() => Promise.resolve()),
    claudeLinkGet: vi.fn(() => Promise.resolve(link)),
    claudeLinkSet: vi.fn(() => Promise.resolve(link)),
    sourcesGet: vi.fn(() => Promise.resolve([])),
    sourcesSet: vi.fn((list: UsageSource[]) => Promise.resolve(list)),
    sourcePick: vi.fn(() => Promise.resolve(null)),
    sourcesDetect: vi.fn(() => Promise.resolve([])),
    onChanged: vi.fn((callback: () => void) => {
      api.changed = callback;
      return Promise.resolve(() => {});
    }),
    changed: () => {},
  };
  return api satisfies UsageApi & { on: boolean };
}

describe('useUsage', () => {
  it('reads nothing but the switch while the reader is off', async () => {
    const api = fakeApi(false);
    const { result } = renderHook(() => useUsage(api, { active: true, range: 'today' }));
    await waitFor(() => expect(result.current.enabled).toBe(false));
    expect(api.summary).not.toHaveBeenCalled();
    expect(api.status).not.toHaveBeenCalled();
    expect(result.current.summary).toBeNull();
  });

  it('reads the numbers when it is on, and not while inactive', async () => {
    const api = fakeApi(true);
    const { result, rerender } = renderHook(
      ({ active }) => useUsage(api, { active, range: 'today' }),
      { initialProps: { active: false } },
    );
    expect(api.enabledGet).not.toHaveBeenCalled();
    rerender({ active: true });
    await waitFor(() => expect(result.current.summary).not.toBeNull());
    expect(result.current.status?.files).toBe(1);
  });

  it('turns the reader on and then reads again', async () => {
    const api = fakeApi(false);
    const { result } = renderHook(() => useUsage(api, { active: true, range: 'today' }));
    await waitFor(() => expect(result.current.enabled).toBe(false));
    await act(async () => {
      await result.current.setEnabled(true);
    });
    expect(api.enabledSet).toHaveBeenCalledWith(true);
    await waitFor(() => expect(result.current.enabled).toBe(true));
    await waitFor(() => expect(result.current.summary).not.toBeNull());
  });

  it('keeps the last good numbers when a read fails', async () => {
    const api = fakeApi(true);
    const { result } = renderHook(() => useUsage(api, { active: true, range: 'today' }));
    await waitFor(() => expect(result.current.summary).not.toBeNull());
    api.summary.mockRejectedValueOnce(new Error('x'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.summary).not.toBeNull();
  });

  it('reads again at once when the reader says something changed', async () => {
    const api = fakeApi(true);
    const { result } = renderHook(() => useUsage(api, { active: true, range: 'today' }));
    await waitFor(() => expect(result.current.summary).not.toBeNull());
    const before = api.summary.mock.calls.length;
    act(() => api.changed());
    await waitFor(() => expect(api.summary.mock.calls.length).toBeGreaterThan(before));
  });

  it('saves a budget and shows what was saved', async () => {
    const api = fakeApi(true);
    const { result } = renderHook(() => useUsage(api, { active: true, range: 'week' }));
    await waitFor(() => expect(result.current.summary).not.toBeNull());
    let ok = false;
    await act(async () => {
      ok = await result.current.setBudgets({ fiveHour: 100, sevenDay: 0 });
    });
    expect(ok).toBe(true);
    expect(api.budgetsSet).toHaveBeenCalledWith({ fiveHour: 100, sevenDay: 0 });
  });
});
