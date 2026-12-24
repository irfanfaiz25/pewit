import type { MascotMode } from '@/lib/ipc/mascot';
import type { NowRow } from '@/lib/ipc/now';
import type { AgentKind } from './pillWords';

/**
 * The lapwing's mind (17H, D-125): pure rules for what the bird shows. No timers and no DOM here; `useMascot` feeds it
 * the time, the signals and a random number, so every rule is tested on its own.
 */

/** What the bird is about, most urgent first. */
export type Mood = 'approval' | 'needsYou' | 'working' | 'done' | 'tired' | 'sleep' | 'idle';

/** A short one-off motion (under 2 s), then the bird is still again. */
export type Moment =
  | 'blink'
  | 'glance'
  | 'crest'
  | 'preen'
  | 'fluff'
  | 'peck'
  | 'shake'
  | 'hop'
  | 'perk'
  | 'stretch'
  | 'look';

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
  glance: 1_800,
  crest: 700,
  preen: 1_400,
  fluff: 1_200,
  peck: 520,
  shake: 420,
  hop: 700,
  perk: 900,
  stretch: 1_600,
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

/**
 * The moment that greets a new mood, if any: it perks up (a hop with the crest up) when an agent starts, hops when the
 * work is done, stretches when it wakes up and looks up at a request.
 */
export function greeting(from: Mood, to: Mood): Moment | null {
  if (to === 'working' && from !== 'working') return 'perk';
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

/** How long until the next idle act: Calm 30 to 90 seconds, Lively 15 to 45. `random` is 0 to 1. */
export function nextMomentIn(mode: MascotMode, random: number): number {
  const [low, high] = mode === 'lively' ? [15, 45] : [30, 90];
  const r = Math.min(1, Math.max(0, random));
  return Math.round((low + (high - low) * r) * 1_000);
}

/** A trip along the pill: across to the other side, or a peek at the notch's edge and back (see `stroll.ts`). */
export type Trip = 'stroll' | 'peek';

/** What the bird does when its idle timer fires. */
export type IdleAct = { kind: 'moment'; moment: Moment } | { kind: 'trip'; trip: Trip };

/** The share of idle acts that are big ones (preen, fluff, a trip): about one in 6 to 7 minutes on Calm, 2 on Lively. */
export const BIG_SHARE: Record<Exclude<MascotMode, 'off'>, number> = { calm: 0.15, lively: 0.3 };

/**
 * Which idle act plays. Most are small (a blink, a glance left and right, a crest flick); a share are big (preening,
 * fluffing up, a trip). A trip needs the pill's right side free, else the bird preens instead.
 */
export function idleAct(mode: MascotMode, random: number, canTravel: boolean): IdleAct {
  const r = Math.min(0.999, Math.max(0, random));
  const big = mode === 'lively' ? BIG_SHARE.lively : BIG_SHARE.calm;
  const moment = (m: Moment): IdleAct => ({ kind: 'moment', moment: m });
  if (r < big) {
    const b = r / big;
    if (b < 0.3) return moment('preen');
    if (b < 0.55) return moment('fluff');
    if (!canTravel) return moment('preen');
    return { kind: 'trip', trip: b < 0.85 ? 'stroll' : 'peek' };
  }
  const s = (r - big) / (1 - big);
  if (s < 0.45) return moment('blink');
  if (s < 0.85) return moment('glance');
  return moment('crest');
}

/** Moods that may have idle moments: a sleeping, tired or busy bird does not fidget. */
export function fidgets(mood: Mood): boolean {
  return mood === 'idle' || mood === 'done';
}

/** What the right side of the closed notch shows beside the bird. */
export type Badge =
  | { kind: 'count'; value: number; alert: boolean }
  | { kind: 'agent'; agent: AgentKind }
  | { kind: 'working' }
  | { kind: 'check' }
  | null;

/** How long the agent's mark shows (with a ping) after an agent starts, before the working dots. */
export const START_MARK_MS = 2_500;

/**
 * Requests and late todos first (the existing count, D-107; it pulses while an agent waits for you); else how many
 * agents work when more than one does; else one agent: its mark just after it started, then the working dots; else a
 * check while an agent's turn is done.
 */
export function badgeOf(
  urgent: number,
  signals: Signals,
  starting: boolean,
  agent: AgentKind = 'claude',
): Badge {
  if (urgent > 0) {
    return { kind: 'count', value: urgent, alert: signals.approvals + signals.waiting > 0 };
  }
  if (signals.working > 1) return { kind: 'count', value: signals.working, alert: false };
  if (signals.working === 1) return starting ? { kind: 'agent', agent } : { kind: 'working' };
  if (signals.done > 0) return { kind: 'check' };
  return null;
}

/** A short message in the island when the work starts or ends (D-125). */
export type Notice = { kind: 'started'; row: NowRow } | { kind: 'finished'; count: number } | null;

/** How long all agents must have been quiet before a start is worth a message (a new turn of the same chat is not). */
export const START_QUIET_MS = 60_000;
/**
 * The island's message waits until the bird has greeted the change in the pill (the mood holds `HOLD_MS`, then the
 * greeting plays), so the two never play over each other.
 */
export const NOTICE_DELAY_MS = HOLD_MS + 1_200;

/** When each agent session last worked (ms), by its row id: a session that just worked again is not a new start. */
export type SeenWorking = ReadonlyMap<string, number>;

/** How long a session is remembered as having worked. */
export const SEEN_FOR_MS = 30 * 60_000;

/**
 * Compares two looks at the agents, row by row (D-132). A start is an agent working that was not a moment ago and had
 * been quiet for `START_QUIET_MS` (so a busy session of several agents tells each new one, and the next turn of the
 * same chat is not a start). The end is told once nobody works: when the last worker stopped, or when a turn is done
 * that was never seen working (a short task that fell between two looks, as Codex's often do).
 */
export function noticeOf(
  before: NowRow[],
  after: NowRow[],
  seen: SeenWorking,
  now: number,
): Notice {
  const ids = (rows: NowRow[], kind: NowRow['kind']) =>
    new Set(rows.filter((row) => row.kind === kind).map((row) => row.id));
  const workingBefore = ids(before, 'agent_working');
  const doneBefore = ids(before, 'agent_done');
  const workingAfter = after.filter((row) => row.kind === 'agent_working');
  const doneAfter = after.filter((row) => row.kind === 'agent_done');

  const started = workingAfter.find(
    (row) =>
      !workingBefore.has(row.id) &&
      now - (seen.get(row.id) ?? Number.NEGATIVE_INFINITY) >= START_QUIET_MS,
  );
  if (started) return { kind: 'started', row: started };

  if (workingAfter.length === 0 && doneAfter.length > 0) {
    if (workingBefore.size > 0) return { kind: 'finished', count: doneAfter.length };
    const fresh = doneAfter.filter((row) => !doneBefore.has(row.id));
    if (fresh.length > 0) return { kind: 'finished', count: fresh.length };
  }
  return null;
}

/** The sessions working now, remembered with `now`; sessions not seen working for `SEEN_FOR_MS` are forgotten. */
export function rememberWorking(
  seen: SeenWorking,
  rows: NowRow[],
  now: number,
): Map<string, number> {
  const next = new Map([...seen].filter(([, at]) => now - at < SEEN_FOR_MS));
  for (const row of rows) if (row.kind === 'agent_working') next.set(row.id, now);
  return next;
}
