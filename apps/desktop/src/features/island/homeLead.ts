import type { Loop, Moment, Mood } from '@/features/mascot/mood';
import type { Ambience } from '@/features/mascot/ambience';
import type { NowKind, NowRow } from '@/lib/ipc/now';

/**
 * Which agent row leads Home (D-129), as pure rules. The banner shows one agent: a request first, then an agent that
 * may wait for a yes, then one that works, then one whose turn is done. Every other row stays in the list.
 */
const LEAD_ORDER: NowKind[] = ['approval', 'agent_waiting', 'agent_working', 'agent_done'];

export function isAgentState(row: NowRow): boolean {
  return row.kind.startsWith('agent_');
}

export interface Split {
  lead: NowRow | null;
  rest: NowRow[];
}

/** The row that leads (the first of the most urgent kind) and the rows left, in their order. */
export function splitLead(rows: NowRow[]): Split {
  for (const kind of LEAD_ORDER) {
    const lead = rows.find((row) => row.kind === kind);
    if (lead) return { lead, rest: rows.filter((row) => row !== lead) };
  }
  return { lead: null, rest: rows };
}

/** What the banner's bird does for a lead row, and the colour field behind it. */
export interface Pose {
  mood: Mood;
  loop: Loop | null;
  moment: Moment | null;
  tone: Ambience;
}

export function poseOf(kind: NowKind): Pose {
  if (kind === 'agent_working')
    return { mood: 'working', loop: 'peck', moment: null, tone: 'work' };
  if (kind === 'agent_done') return { mood: 'done', loop: null, moment: 'hop', tone: 'done' };
  return { mood: 'needsYou', loop: 'nod', moment: null, tone: 'attention' };
}
