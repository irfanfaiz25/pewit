import type { Loop, Moment, Mood } from '@/features/mascot/mood';
import type { NowKind, NowRow } from '@/lib/ipc/now';

/**
 * Which row leads Home (D-129, D-148), as pure rules. The headline shows one thing: a request first, then an agent that
 * may wait for a yes, a reminder, a prayer to be answered or near, an agent that works, one whose turn is done, and then the first todo. Every other row
 * stays in the list.
 */
const LEAD_ORDER: NowKind[] = [
  'approval',
  'agent_waiting',
  'reminder',
  'prayer_ask',
  'prayer',
  'findings_ready',
  'findings_waiting',
  'agent_working',
  'agent_done',
  'overdue',
  'due_today',
];

/**
 * Kinds that wait for the person: only these come before a meeting that is about to start. A reminder on Home is one
 * that is still to come (one that fired waits in the bar above).
 */
export const NEEDS_YOU: readonly NowKind[] = ['approval', 'agent_waiting'];

export function isAgentState(row: NowRow): boolean {
  return row.kind.startsWith('agent_');
}

/** One row stands for the findings of a Space that wait for the same thing: to be checked, or for a reply. */
export function isFindings(
  row: NowRow,
): row is NowRow & { kind: 'findings_ready' | 'findings_waiting' } {
  return row.kind === 'findings_ready' || row.kind === 'findings_waiting';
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

/** How the lapwing on the day line acts the lead row out. */
export interface Pose {
  mood: Mood;
  loop: Loop | null;
  moment: Moment | null;
}

export function poseOf(kind: NowKind | null): Pose {
  switch (kind) {
    case 'agent_working':
      return { mood: 'working', loop: 'peck', moment: null };
    case 'agent_done':
      return { mood: 'done', loop: null, moment: 'hop' };
    case 'approval':
    case 'agent_waiting':
      return { mood: 'needsYou', loop: 'nod', moment: null };
    default:
      return { mood: 'idle', loop: null, moment: null };
  }
}

/** How many other rows Home lists under the headline; the rest is a count, so what is below is never pushed out. */
export const HOME_REST_MAX = 3;

/** The order the short list is read in: what needs the person, then work in progress, then what is done. */
const SHOW_ORDER: NowKind[] = [
  'approval',
  'agent_waiting',
  'reminder',
  'prayer_ask',
  'prayer',
  'findings_ready',
  'findings_waiting',
  'overdue',
  'agent_working',
  'agent_done',
  'due_today',
];

export interface Shown {
  rows: NowRow[];
  /** Agent rows that did not fit, only counted. */
  hiddenAgents: number;
  /** Other rows that did not fit (todos, reminders, requests). */
  hiddenOthers: number;
}

/** The first `HOME_REST_MAX` rows in reading order, and how many of each sort were left out. */
export function shownRows(rest: NowRow[]): Shown {
  const sorted = [...rest].sort((a, b) => SHOW_ORDER.indexOf(a.kind) - SHOW_ORDER.indexOf(b.kind));
  const rows = sorted.slice(0, HOME_REST_MAX);
  const hidden = sorted.slice(HOME_REST_MAX);
  return {
    rows,
    hiddenAgents: hidden.filter(isAgentState).length,
    hiddenOthers: hidden.length - hidden.filter(isAgentState).length,
  };
}
