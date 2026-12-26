import { describe, expect, it } from 'vitest';
import type { NowRow } from '@/lib/ipc/now';
import {
  HOLD_MS,
  SLOW_AFTER_MS,
  START_QUIET_MS,
  badgeOf,
  fidgets,
  greeting,
  idleAct,
  isNight,
  loopOf,
  moodOf,
  nextMomentIn,
  noticeOf,
  rememberWorking,
  SEEN_FOR_MS,
  settle,
  settled,
  signalsOf,
  sweating,
  type Signals,
} from './mood';

const row = (patch: Partial<NowRow>): NowRow => ({
  kind: 'agent_working',
  id: 'x',
  title: 'pewit',
  spaceId: null,
  date: null,
  time: null,
  agent: 'claude',
  count: null,
  ...patch,
});

const calm: Signals = {
  approvals: 0,
  waiting: 0,
  working: 0,
  done: 0,
  fiveHourPercent: null,
  hour: 12,
};

describe('the lapwing mood', () => {
  it('counts agents and requests from the Home list', () => {
    const rows = [
      row({ kind: 'approval' }),
      row({ kind: 'agent_working', id: 'a' }),
      row({ kind: 'agent_working', id: 'b' }),
      row({ kind: 'agent_done' }),
      row({ kind: 'overdue' }),
    ];
    expect(signalsOf(rows, 40, 9)).toEqual({
      approvals: 1,
      waiting: 0,
      working: 2,
      done: 1,
      fiveHourPercent: 40,
      hour: 9,
    });
  });

  it('puts what needs the person first, then work, then rest', () => {
    expect(moodOf({ ...calm, approvals: 1, waiting: 1, working: 1 })).toBe('approval');
    expect(moodOf({ ...calm, waiting: 1, working: 1 })).toBe('needsYou');
    expect(moodOf({ ...calm, working: 1, done: 1 })).toBe('working');
    expect(moodOf({ ...calm, done: 1 })).toBe('done');
    expect(moodOf({ ...calm, fiveHourPercent: 100, hour: 2 })).toBe('tired');
    expect(moodOf({ ...calm, hour: 2 })).toBe('sleep');
    expect(moodOf(calm)).toBe('idle');
    // Work wakes a sleeping bird.
    expect(moodOf({ ...calm, hour: 2, working: 1 })).toBe('working');
  });

  it('sleeps from 23:00 to 05:59 and sweats from 90 % until the limit', () => {
    expect([22, 23, 0, 5, 6].map(isNight)).toEqual([false, true, true, true, false]);
    expect(sweating(null)).toBe(false);
    expect(sweating(89.9)).toBe(false);
    expect(sweating(90)).toBe(true);
    expect(sweating(100)).toBe(false);
  });

  it('follows a new mood only after it held for the hold time', () => {
    const start = settled('idle', 0);
    const waiting = settle(start, 'working', 100);
    expect(waiting.mood).toBe('idle');
    expect(settle(waiting, 'working', 100 + HOLD_MS - 1).mood).toBe('idle');
    expect(settle(waiting, 'working', 100 + HOLD_MS).mood).toBe('working');
    // A guess that flips back in time never shows, and a third mood starts the wait again.
    expect(settle(waiting, 'idle', 200)).toEqual(settled('idle', 200));
    expect(settle(waiting, 'needsYou', 200)).toEqual({
      mood: 'idle',
      candidate: 'needsYou',
      since: 200,
    });
  });

  it('greets a start with a perk, a finished turn with a hop, waking with a stretch, a request with a look', () => {
    expect(greeting('working', 'done')).toBe('hop');
    expect(greeting('done', 'done')).toBeNull();
    expect(greeting('sleep', 'idle')).toBe('stretch');
    expect(greeting('working', 'needsYou')).toBe('look');
    expect(greeting('needsYou', 'approval')).toBeNull();
    expect(greeting('idle', 'working')).toBe('perk');
    expect(greeting('working', 'working')).toBeNull();
  });

  it('pecks while working, slower after a while, and nods while it needs the person', () => {
    expect(loopOf('working', 0)).toBe('peck');
    expect(loopOf('working', SLOW_AFTER_MS)).toBe('peckSlow');
    expect(loopOf('needsYou', 0)).toBe('nod');
    expect(loopOf('approval', 0)).toBe('nod');
    expect(loopOf('idle', 0)).toBeNull();
    expect(loopOf('sleep', 0)).toBeNull();
  });

  it('plans idle acts 30 to 90 seconds apart when calm and 15 to 45 when lively', () => {
    expect(nextMomentIn('calm', 0)).toBe(30_000);
    expect(nextMomentIn('calm', 1)).toBe(90_000);
    expect(nextMomentIn('lively', 0)).toBe(15_000);
    expect(nextMomentIn('lively', 2)).toBe(45_000);
    expect(fidgets('idle')).toBe(true);
    expect(fidgets('working')).toBe(false);
    expect(fidgets('sleep')).toBe(false);
  });

  it('mostly plays small moments, sometimes a big one or a trip, and only travels when the right side is free', () => {
    const moment = (m: string) => ({ kind: 'moment', moment: m });
    // Calm: the first 15 % are big ones.
    expect(idleAct('calm', 0, true)).toEqual(moment('preen'));
    expect(idleAct('calm', 0.06, true)).toEqual(moment('fluff'));
    expect(idleAct('calm', 0.1, true)).toEqual({ kind: 'trip', trip: 'stroll' });
    expect(idleAct('calm', 0.14, true)).toEqual({ kind: 'trip', trip: 'peek' });
    expect(idleAct('calm', 0.1, false)).toEqual(moment('preen'));
    expect(idleAct('calm', 0.2, true)).toEqual(moment('blink'));
    expect(idleAct('calm', 0.6, true)).toEqual(moment('glance'));
    expect(idleAct('calm', 0.99, true)).toEqual(moment('crest'));
    // Lively has twice the share of big ones.
    expect(idleAct('lively', 0.25, true)).toEqual({ kind: 'trip', trip: 'stroll' });
    expect(idleAct('calm', 0.25, true)).toEqual(moment('blink'));
    let trips = 0;
    for (let i = 0; i < 1000; i += 1) {
      if (idleAct('calm', i / 1000, true).kind === 'trip') trips += 1;
    }
    expect(trips / 1000).toBeCloseTo(0.15 * 0.45, 2);
  });

  it('shows what needs the person, else busy agents, the mark of one that started, its dots, or a check', () => {
    expect(badgeOf(2, { ...calm, working: 3 }, false)).toEqual({
      kind: 'count',
      value: 2,
      alert: false,
    });
    expect(badgeOf(1, { ...calm, waiting: 1 }, false)).toEqual({
      kind: 'count',
      value: 1,
      alert: true,
    });
    expect(badgeOf(0, { ...calm, working: 3 }, true)).toEqual({
      kind: 'count',
      value: 3,
      alert: false,
    });
    expect(badgeOf(0, { ...calm, working: 1 }, true)).toEqual({ kind: 'agent', agent: 'claude' });
    expect(badgeOf(0, { ...calm, working: 1 }, false)).toEqual({ kind: 'working' });
    expect(badgeOf(0, { ...calm, done: 1 }, false)).toEqual({ kind: 'check' });
    expect(badgeOf(0, calm, false)).toBeNull();
  });

  it('tells each new agent that starts, but not the next turn of one that just worked', () => {
    const a = row({ id: 'a', title: 'site' });
    const b = row({ id: 'b', title: 'api' });
    const none = new Map<string, number>();
    expect(noticeOf([], [a], none, 0)).toEqual({ kind: 'started', row: a });
    // Another agent is busy already: a new one is still news (this used to be swallowed).
    expect(noticeOf([a], [a, b], new Map([['a', 0]]), START_QUIET_MS)).toEqual({
      kind: 'started',
      row: b,
    });
    // The same session worked half a minute ago: its next turn is not a start.
    expect(noticeOf([], [a], new Map([['a', 0]]), 30_000)).toBeNull();
    expect(noticeOf([], [a], new Map([['a', 0]]), START_QUIET_MS)).toEqual({
      kind: 'started',
      row: a,
    });
    expect(noticeOf([a], [a], none, 0)).toBeNull();
  });

  it('tells the end once nobody works, also for a task that fell between two looks', () => {
    const work = row({ id: 'a' });
    const done = (id: string) => row({ id, kind: 'agent_done' });
    const none = new Map<string, number>();
    expect(noticeOf([work], [done('a'), done('b')], none, 0)).toEqual({
      kind: 'finished',
      count: 2,
    });
    // Never seen working (a 16 s Codex task): a new done row is still told, counting only the new ones.
    expect(noticeOf([done('a')], [done('a'), done('c')], none, 0)).toEqual({
      kind: 'finished',
      count: 1,
    });
    expect(noticeOf([done('a')], [done('a')], none, 0)).toBeNull();
    // Someone else still works: the end waits.
    const other = row({ id: 'z' });
    expect(noticeOf([work, other], [done('a'), other], none, 0)).toBeNull();
    expect(noticeOf([work], [], none, 0)).toBeNull();
  });

  it('remembers which sessions worked, and forgets them after a while', () => {
    const a = row({ id: 'a' });
    const seen = rememberWorking(new Map(), [a, row({ id: 'd', kind: 'agent_done' })], 1_000);
    expect([...seen]).toEqual([['a', 1_000]]);
    const later = rememberWorking(seen, [], 1_000 + SEEN_FOR_MS);
    expect(later.size).toBe(0);
  });
});
