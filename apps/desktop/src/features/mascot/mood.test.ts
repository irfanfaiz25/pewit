import { describe, expect, it } from 'vitest';
import type { NowRow } from '@/lib/ipc/now';
import {
  HOLD_MS,
  SLOW_AFTER_MS,
  START_QUIET_MS,
  badgeOf,
  fidgets,
  greeting,
  idleMoment,
  isNight,
  loopOf,
  moodOf,
  nextMomentIn,
  noticeOf,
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

  it('greets a finished turn with a hop, waking with a stretch, a request with a look', () => {
    expect(greeting('working', 'done')).toBe('hop');
    expect(greeting('done', 'done')).toBeNull();
    expect(greeting('sleep', 'idle')).toBe('stretch');
    expect(greeting('working', 'needsYou')).toBe('look');
    expect(greeting('needsYou', 'approval')).toBeNull();
    expect(greeting('idle', 'working')).toBeNull();
  });

  it('pecks while working, slower after a while, and nods while it needs the person', () => {
    expect(loopOf('working', 0)).toBe('peck');
    expect(loopOf('working', SLOW_AFTER_MS)).toBe('peckSlow');
    expect(loopOf('needsYou', 0)).toBe('nod');
    expect(loopOf('approval', 0)).toBe('nod');
    expect(loopOf('idle', 0)).toBeNull();
    expect(loopOf('sleep', 0)).toBeNull();
  });

  it('plans idle moments 3 to 10 minutes apart when calm and 1 to 4 when lively', () => {
    expect(nextMomentIn('calm', 0)).toBe(3 * 60_000);
    expect(nextMomentIn('calm', 1)).toBe(10 * 60_000);
    expect(nextMomentIn('lively', 0)).toBe(60_000);
    expect(nextMomentIn('lively', 2)).toBe(4 * 60_000);
    expect(idleMoment('calm', 0)).toBe('blink');
    expect(idleMoment('calm', 0.7)).toBe('tilt');
    expect(idleMoment('calm', 0.99)).toBe('crest');
    expect(idleMoment('lively', 0.95)).toBe('hop');
    expect(fidgets('idle')).toBe(true);
    expect(fidgets('working')).toBe(false);
    expect(fidgets('sleep')).toBe(false);
  });

  it('shows the count of what needs the person, else of busy agents, else a check', () => {
    expect(badgeOf(2, { ...calm, working: 3 })).toEqual({ kind: 'count', value: 2 });
    expect(badgeOf(0, { ...calm, working: 3 })).toEqual({ kind: 'count', value: 3 });
    expect(badgeOf(0, { ...calm, working: 1 })).toBeNull();
    expect(badgeOf(0, { ...calm, done: 1 })).toEqual({ kind: 'check' });
    expect(badgeOf(0, calm)).toBeNull();
  });

  it('tells a start only after a quiet minute, and the end when the last agent stops', () => {
    const rows = [row({ kind: 'agent_working', title: 'site' })];
    const working = { ...calm, working: 1 };
    expect(noticeOf(calm, working, rows, 0, START_QUIET_MS)).toEqual({
      kind: 'started',
      row: rows[0],
    });
    expect(noticeOf(calm, working, rows, 1_000, 30_000)).toBeNull();
    expect(noticeOf(working, { ...calm, done: 2 }, [], 0, 1)).toEqual({
      kind: 'finished',
      count: 2,
    });
    expect(noticeOf(working, calm, [], 0, 1)).toBeNull();
    expect(noticeOf(working, working, rows, 0, 1)).toBeNull();
  });
});
