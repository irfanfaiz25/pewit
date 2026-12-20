import type { MascotMode } from '@/lib/ipc/mascot';
import type { NowRow } from '@/lib/ipc/now';

/**
 * The lapwing's mind (17H, D-125): pure rules for what the bird shows. No timers and no DOM here; `useMascot` feeds it
 * the time, the signals and a random number, so every rule is tested on its own.
 */

/** What the bird is about, most urgent first. */
export type Mood = 'approval' | 'needsYou' | 'working' | 'done' | 'tired' | 'sleep' | 'idle';

/** A short one-off motion (1 to 2 s), then the bird is still again. */
export type Moment = 'blink' | 'tilt' | 'crest' | 'stretch' | 'hop' | 'look';

/** A motion that repeats while its mood lasts: the only loops the island has. */
export type Loop = 'peck' | 'peckSlow' | 'nod';

export interface Signals {
  approvals: number;
  waiting: number;
  working: number;
  done: number;
  /** The usual Claude account's 5 hour window, when reported. */
  fiveHourPercent: number | null;
  /** The local hour, 0 to 23. */
  hour: number;
}

/** A state must last this long before the bird follows it: a guessed "waiting" may flip back within a second. */
export const HOLD_MS = 3_000;
/** After this long working, the pecking slows down (and costs less). */
export const SLOW_AFTER_MS = 10 * 60_000;
/** Each moment's length; the CSS keyframes use the same numbers. */
export const MOMENT_MS: Record<Moment, number> = {
  blink: 400,
  tilt: 1_200,
  crest: 900,
  stretch: 1_600,
  hop: 900,
  look: 1_200,
};

/** Counts what the Home list says about agents and requests. */
export function signalsOf(rows: NowRow[], fiveHourPercent: number | null, hour: number): Signals {
  const count = (kind: NowRow['kind']) => rows.filter((row) => row.kind === kind).length;
  return {
    approvals: count('approval'),
    waiting: count('agent_waiting'),
    working: count('agent_working'),
    done: count('agent_done'),
    fiveHourPercent,
    hour,
  };
}

/** Night: 23:00 to 05:59, the bird sleeps unless something happens. */
export function isNight(hour: number): boolean {
  return hour >= 23 || hour < 6;
}

export function moodOf(signals: Signals): Mood {
  if (signals.approvals > 0) return 'approval';
  if (signals.waiting > 0) return 'needsYou';
  if (signals.working > 0) return 'working';
  if (signals.done > 0) return 'done';
  if (signals.fiveHourPercent !== null && signals.fiveHourPercent >= 100) return 'tired';
  if (isNight(signals.hour)) return 'sleep';
  return 'idle';
}

/** One drop of sweat while the 5 hour window is nearly used (90 % and up, before it is all used). */
export function sweating(fiveHourPercent: number | null): boolean {
  return fiveHourPercent !== null && fiveHourPercent >= 90 && fiveHourPercent < 100;
}

/** The mood shown, the one waiting to be shown, and since when it waits. */
export interface Settled {
  mood: Mood;
  candidate: Mood;
  since: number;
}

export function settled(mood: Mood, now: number): Settled {
  return { mood, candidate: mood, since: now };
}

/** Follows `next` only after it held for `HOLD_MS`; a change that comes back in time never shows. */
export function settle(previous: Settled, next: Mood, now: number): Settled {
  if (next === previous.mood) return settled(next, now);
  if (next !== previous.candidate) return { mood: previous.mood, candidate: next, since: now };
  if (now - previous.since >= HOLD_MS) return settled(next, now);
  return previous;
}

/** The moment that greets a new mood, if any: a hop when the work is done, a stretch when the bird wakes up. */
export function greeting(from: Mood, to: Mood): Moment | null {
  if (to === 'done' && from !== 'done') return 'hop';
  if (from === 'sleep' && to === 'idle') return 'stretch';
  if ((to === 'needsYou' || to === 'approval') && from !== 'needsYou' && from !== 'approval') {
    return 'look';
  }
  return null;
}

/** The loop of a mood, if it has one. Pecking slows down after `SLOW_AFTER_MS` of work. */
export function loopOf(mood: Mood, workingFor: number): Loop | null {
  if (mood === 'working') return workingFor >= SLOW_AFTER_MS ? 'peckSlow' : 'peck';
  if (mood === 'needsYou' || mood === 'approval') return 'nod';
  return null;
}

/** How long until the next idle moment: Calm 3 to 10 minutes, Lively 1 to 4. `random` is 0 to 1. */
export function nextMomentIn(mode: MascotMode, random: number): number {
  const [low, high] = mode === 'lively' ? [1, 4] : [3, 10];
  const r = Math.min(1, Math.max(0, random));
  return Math.round((low + (high - low) * r) * 60_000);
}

/** Which idle moment plays. Calm keeps to small ones; Lively adds a look around and a hop. */
export function idleMoment(mode: MascotMode, random: number): Moment {
  const r = Math.min(0.999, Math.max(0, random));
  if (mode === 'lively') {
    if (r < 0.35) return 'blink';
    if (r < 0.55) return 'tilt';
    if (r < 0.75) return 'crest';
    if (r < 0.9) return 'look';
    return 'hop';
  }
  if (r < 0.6) return 'blink';
  if (r < 0.85) return 'tilt';
  return 'crest';
}

/** Moods that may have idle moments: a sleeping, tired or busy bird does not fidget. */
export function fidgets(mood: Mood): boolean {
  return mood === 'idle' || mood === 'done';
}

/** What the right side of the closed notch shows beside the bird. */
export type Badge = { kind: 'count'; value: number } | { kind: 'check' } | null;

/**
 * Requests and late todos first (the existing count, D-107); else how many agents work when more than one does; else
 * a check while an agent's turn is done.
 */
export function badgeOf(urgent: number, signals: Signals): Badge {
  if (urgent > 0) return { kind: 'count', value: urgent };
  if (signals.working > 1) return { kind: 'count', value: signals.working };
  if (signals.working === 0 && signals.done > 0) return { kind: 'check' };
  return null;
}

/** A short message in the island when the work starts or ends (D-125). */
export type Notice = { kind: 'started'; row: NowRow } | { kind: 'finished'; count: number } | null;

/** How long all agents must have been quiet before a start is worth a message (a new turn of the same chat is not). */
export const START_QUIET_MS = 60_000;

/**
 * Compares two looks at the agents. A start is told only when nothing worked for `START_QUIET_MS` before; the end only
 * when the last working agent stops and at least one turn is done.
 */
export function noticeOf(
  before: Signals,
  after: Signals,
  rows: NowRow[],
  lastWorkingAt: number,
  now: number,
): Notice {
  if (before.working === 0 && after.working > 0 && now - lastWorkingAt >= START_QUIET_MS) {
    const row = rows.find((r) => r.kind === 'agent_working');
    return row ? { kind: 'started', row } : null;
  }
  if (before.working > 0 && after.working === 0 && after.done > 0) {
    return { kind: 'finished', count: after.done };
  }
  return null;
}
