import { describe, expect, it } from 'vitest';
import type { NowRow } from '@/lib/ipc/now';
import { HOME_REST_MAX, isAgentState, poseOf, shownRows, splitLead } from './homeLead';

const row = (kind: NowRow['kind'], id: string): NowRow => ({
  kind,
  id,
  title: id,
  spaceId: null,
  date: null,
  time: null,
  agent: 'claude',
});

describe('the Home banner', () => {
  it('leads with a request, then a waiting agent, then one that works, then a finished one', () => {
    const rows = [
      row('overdue', 'todo'),
      row('agent_done', 'done'),
      row('agent_working', 'work'),
      row('agent_waiting', 'wait'),
      row('approval', 'ask'),
    ];
    expect(splitLead(rows).lead?.id).toBe('ask');
    expect(splitLead(rows.filter((r) => r.id !== 'ask')).lead?.id).toBe('wait');
    expect(splitLead(rows.filter((r) => !['ask', 'wait'].includes(r.id))).lead?.id).toBe('work');
    expect(splitLead([row('overdue', 'todo'), row('agent_done', 'done')]).lead?.id).toBe('done');
  });

  it('keeps the other rows, in order, and has no banner without an agent', () => {
    const rows = [row('agent_working', 'a'), row('overdue', 'b'), row('agent_working', 'c')];
    const { lead, rest } = splitLead(rows);
    expect(lead?.id).toBe('a');
    expect(rest.map((r) => r.id)).toEqual(['b', 'c']);
    const plain = [row('reminder', 'r'), row('due_today', 'd')];
    expect(splitLead(plain)).toEqual({ lead: null, rest: plain });
    expect(splitLead([])).toEqual({ lead: null, rest: [] });
  });

  it('knows which rows are an agent state (a request is not one: it has a button)', () => {
    expect(isAgentState(row('agent_working', 'x'))).toBe(true);
    expect(isAgentState(row('approval', 'x'))).toBe(false);
    expect(isAgentState(row('overdue', 'x'))).toBe(false);
  });

  it('acts each state out: pecks while it works, nods while it waits, hops once when done', () => {
    expect(poseOf('agent_working')).toMatchObject({ mood: 'working', loop: 'peck', tone: 'work' });
    expect(poseOf('agent_waiting')).toMatchObject({
      mood: 'needsYou',
      loop: 'nod',
      tone: 'attention',
    });
    expect(poseOf('approval')).toMatchObject({ loop: 'nod', tone: 'attention' });
    expect(poseOf('agent_done')).toMatchObject({
      mood: 'done',
      loop: null,
      moment: 'hop',
      tone: 'done',
    });
  });

  it('lists at most a few other rows, working agents before finished ones, and counts the rest', () => {
    const rows = [
      row('agent_done', 'd1'),
      row('agent_done', 'd2'),
      row('agent_done', 'd3'),
      row('agent_working', 'w1'),
      row('overdue', 't1'),
      row('due_today', 't2'),
    ];
    const shown = shownRows(rows);
    expect(shown.rows).toHaveLength(HOME_REST_MAX);
    // An overdue todo, then the working agent, then a finished one; the rest is only counted.
    expect(shown.rows.map((r) => r.id)).toEqual(['t1', 'w1', 'd1']);
    expect(shown.hiddenAgents).toBe(2);
    expect(shown.hiddenOthers).toBe(1);
    expect(shownRows([])).toEqual({ rows: [], hiddenAgents: 0, hiddenOthers: 0 });
  });
});
