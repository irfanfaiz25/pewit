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
  count: null,
});

describe('what leads Home', () => {
  it('leads with a request, a waiting agent, a reminder, what is ready to check, an agent that works, a finished one, then todos', () => {
    const rows = [
      row('overdue', 'todo'),
      row('agent_done', 'done'),
      row('agent_working', 'work'),
      row('agent_waiting', 'wait'),
      row('reminder', 'bell'),
      row('due_today', 'today'),
      row('approval', 'ask'),
      row('findings_ready', 'check'),
    ];
    const order: string[] = [];
    let left = rows;
    while (left.length > 0) {
      const { lead, rest } = splitLead(left);
      order.push(lead?.id ?? '');
      left = rest;
    }
    expect(order).toEqual(['ask', 'wait', 'bell', 'check', 'work', 'done', 'todo', 'today']);
  });

  it('keeps the other rows, in order, and has no lead without rows', () => {
    const rows = [row('agent_working', 'a'), row('overdue', 'b'), row('agent_working', 'c')];
    const { lead, rest } = splitLead(rows);
    expect(lead?.id).toBe('a');
    expect(rest.map((r) => r.id)).toEqual(['b', 'c']);
    expect(splitLead([])).toEqual({ lead: null, rest: [] });
  });

  it('knows which rows are an agent state (a request is not one: it has a button)', () => {
    expect(isAgentState(row('agent_working', 'x'))).toBe(true);
    expect(isAgentState(row('approval', 'x'))).toBe(false);
    expect(isAgentState(row('overdue', 'x'))).toBe(false);
  });

  it('acts each state out: pecks while it works, nods while it waits, hops once when done', () => {
    expect(poseOf('agent_working')).toMatchObject({ mood: 'working', loop: 'peck' });
    expect(poseOf('agent_waiting')).toMatchObject({ mood: 'needsYou', loop: 'nod' });
    expect(poseOf('approval')).toMatchObject({ mood: 'needsYou', loop: 'nod' });
    expect(poseOf('agent_done')).toMatchObject({ mood: 'done', loop: null, moment: 'hop' });
    expect(poseOf(null)).toEqual({ mood: 'idle', loop: null, moment: null });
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
