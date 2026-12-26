import { describe, expect, it } from 'vitest';
import type { NowRow } from '@/lib/ipc/now';
import { elapsedOf, RUN_GAP_MS, RUN_KEEP_MS, trackRuns } from './workRuns';

const row = (id: string, kind: NowRow['kind'] = 'agent_working'): NowRow => ({
  kind,
  id,
  title: id,
  spaceId: null,
  date: null,
  time: null,
  agent: 'claude',
  count: null,
});

describe('how long an agent has worked', () => {
  it('times a run from the first look that saw it working', () => {
    const first = trackRuns(new Map(), [], 0, false);
    const started = trackRuns(first, [row('a')], 10_000, true);
    expect(elapsedOf(started, row('a'), 70_000)).toBe(60_000);
    // Later looks keep the start.
    const later = trackRuns(started, [row('a')], 40_000, true);
    expect(elapsedOf(later, row('a'), 70_000)).toBe(60_000);
  });

  it('knows no start for an agent that was already working at the first look', () => {
    const runs = trackRuns(new Map(), [row('a')], 0, false);
    expect(elapsedOf(runs, row('a'), 5_000)).toBeNull();
    // It stops and works again: now the start is seen.
    const gone = trackRuns(runs, [], 10_000, true);
    const again = trackRuns(gone, [row('a')], 20_000, true);
    expect(elapsedOf(again, row('a'), 25_000)).toBe(5_000);
  });

  it('keeps one run over short gaps and starts a new one after a long one', () => {
    let runs = trackRuns(new Map(), [row('a')], 0, true);
    runs = trackRuns(runs, [row('a', 'agent_waiting')], 30_000, true);
    runs = trackRuns(runs, [row('a')], RUN_GAP_MS - 1, true);
    expect(elapsedOf(runs, row('a'), RUN_GAP_MS)).toBe(RUN_GAP_MS);
    runs = trackRuns(runs, [], RUN_GAP_MS + 10_000, true);
    runs = trackRuns(runs, [row('a')], RUN_GAP_MS * 3, true);
    expect(elapsedOf(runs, row('a'), RUN_GAP_MS * 3)).toBe(0);
  });

  it('shows no clock for an agent that is not working, and forgets old runs', () => {
    const runs = trackRuns(new Map(), [row('a')], 0, true);
    expect(elapsedOf(runs, row('a', 'agent_done'), 5_000)).toBeNull();
    expect(trackRuns(runs, [], RUN_KEEP_MS, true).size).toBe(0);
  });
});
