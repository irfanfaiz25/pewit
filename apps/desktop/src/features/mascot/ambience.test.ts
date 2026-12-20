import { describe, expect, it } from 'vitest';
import type { NowRow } from '@/lib/ipc/now';
import { agentName, ambienceOf, nightField, pillLineOf } from './ambience';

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

describe('the pill background and line', () => {
  it('moves only while there is work, a request or a finished turn', () => {
    expect(ambienceOf('working')).toBe('work');
    expect(ambienceOf('needsYou')).toBe('attention');
    expect(ambienceOf('approval')).toBe('attention');
    expect(ambienceOf('done')).toBe('done');
    for (const mood of ['idle', 'sleep', 'tired'] as const) expect(ambienceOf(mood)).toBeNull();
    expect([22, 23, 3, 6].map(nightField)).toEqual([false, true, true, false]);
  });

  it('names agents as Home does', () => {
    expect(agentName(null)).toBe('Claude');
    expect(agentName('claude')).toBe('Claude');
    expect(agentName('codex')).toBe('Codex');
    expect(agentName('AIF (pro)')).toBe('AIF (pro)');
  });

  it('says who works on what and for how long, or how many work', () => {
    expect(pillLineOf('working', [row({ title: 'site' })], null, 125_000)).toEqual({
      kind: 'working',
      name: 'Claude',
      detail: 'site',
      minutes: 2,
    });
    expect(
      pillLineOf('working', [row({ id: 'a' }), row({ id: 'b', agent: 'codex' })], null, 0),
    ).toEqual({ kind: 'workingMany', count: 2 });
  });

  it('puts a request or a waiting agent first, then a finished turn', () => {
    const rows = [
      row({ kind: 'approval', agent: 'codex', title: 'Bash' }),
      row({ kind: 'agent_waiting', title: 'api' }),
    ];
    expect(pillLineOf('approval', rows, null, 0)).toEqual({
      kind: 'approval',
      name: 'Codex',
      detail: 'Bash',
    });
    expect(pillLineOf('needsYou', rows, null, 0)).toEqual({
      kind: 'waiting',
      name: 'Claude',
      detail: 'api',
    });
    expect(pillLineOf('done', [row({ kind: 'agent_done' })], null, 0)).toEqual({
      kind: 'done',
      count: 1,
    });
  });

  it('shows the next timed todo at rest, and nothing when there is none', () => {
    const next = { title: 'Team call', time: '16:00' };
    expect(pillLineOf('idle', [], next, 0)).toEqual({ kind: 'next', ...next });
    expect(pillLineOf('sleep', [], next, 0)).toEqual({ kind: 'next', ...next });
    expect(pillLineOf('idle', [], null, 0)).toBeNull();
    // A mood its row has already left falls back to what is next.
    expect(pillLineOf('working', [], next, 0)).toEqual({ kind: 'next', ...next });
  });
});
