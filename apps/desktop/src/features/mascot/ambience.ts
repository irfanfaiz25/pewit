import type { NowRow } from '@/lib/ipc/now';
import { isNight, type Mood } from './mood';

/**
 * The pill's background and middle line (D-128), as pure rules. The background is a soft moving colour field that
 * says how the work goes without words; it fills the whole pill, so on a notched Mac it shows on both wings. The line
 * is for a Mac without a notch, whose pill has a visible middle: who works, on what, for how long, or what is next.
 */

/** The colour field: clouds while an agent works, warmer and slower while it needs you, one sheen when done. */
export type Ambience = 'work' | 'attention' | 'done';

/** Idle, asleep or tired: no field, so a resting pill runs no animation at all. */
export function ambienceOf(mood: Mood): Ambience | null {
  if (mood === 'working') return 'work';
  if (mood === 'needsYou' || mood === 'approval') return 'attention';
  if (mood === 'done') return 'done';
  return null;
}

/** The work's clouds turn a dim blue at night (23:00 to 05:59). */
export function nightField(hour: number): boolean {
  return isNight(hour);
}

/** Which of the two agents a row belongs to: Codex, or Claude (also an APX profile, which runs Claude Code). */
export type AgentKind = 'claude' | 'codex';

export function agentKind(agent: string | null): AgentKind {
  return agent === 'codex' ? 'codex' : 'claude';
}

/** The name shown for an agent row: an added folder's name (an APX profile) as is, else Claude or Codex. */
export function agentName(agent: string | null): string {
  if (agent === 'codex') return 'Codex';
  if (!agent || agent === 'claude') return 'Claude';
  return agent;
}

/** What the middle of a floating pill says; the component translates it. */
export type PillLine =
  | { kind: 'approval'; name: string; detail: string }
  | { kind: 'waiting'; name: string; detail: string }
  | { kind: 'working'; name: string; detail: string; minutes: number }
  | { kind: 'workingMany'; count: number }
  | { kind: 'done'; count: number }
  | { kind: 'next'; title: string; time: string }
  | null;

/** The next todo due today with a time, when there is one. */
export interface NextUp {
  title: string;
  time: string;
}

/**
 * Follows the bird's mood, so the line and the bird never disagree: a request first, then a waiting agent, the
 * working one (with its minutes) or how many work, a finished turn; at rest the next timed todo of today, or nothing.
 */
export function pillLineOf(
  mood: Mood,
  rows: NowRow[],
  next: NextUp | null,
  workingMs: number,
): PillLine {
  const first = (kind: NowRow['kind']) => rows.find((row) => row.kind === kind);
  const count = (kind: NowRow['kind']) => rows.filter((row) => row.kind === kind).length;
  if (mood === 'approval') {
    const row = first('approval');
    if (row) return { kind: 'approval', name: agentName(row.agent), detail: row.title };
  }
  if (mood === 'needsYou') {
    const row = first('agent_waiting');
    if (row) return { kind: 'waiting', name: agentName(row.agent), detail: row.title };
  }
  if (mood === 'working') {
    const working = count('agent_working');
    if (working > 1) return { kind: 'workingMany', count: working };
    const row = first('agent_working');
    if (row) {
      return {
        kind: 'working',
        name: agentName(row.agent),
        detail: row.title,
        minutes: Math.max(0, Math.floor(workingMs / 60_000)),
      };
    }
  }
  if (mood === 'done') return { kind: 'done', count: Math.max(1, count('agent_done')) };
  if (next) return { kind: 'next', title: next.title, time: next.time };
  return null;
}
