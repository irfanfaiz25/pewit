import { describe, expect, it } from 'vitest';
import { statusTicksOf } from './statusTicks';

const day = { from: 480, to: 1200, step: 10 } as const;

describe('the ticks of the closed notch', () => {
  it('are the day at rest: one for every ten minutes, lit up to now', () => {
    for (const mood of ['idle', 'sleep', 'tired', 'done'] as const) {
      expect(statusTicksOf(mood, 62, day, 840)).toEqual({
        about: 'day',
        count: 72,
        share: 0.5,
        tone: 'paper',
      });
    }
    expect(statusTicksOf('idle', null, day, 60).share).toBe(0);
  });

  it('are the 5 hour limit while an agent works, in the colour of its level', () => {
    expect(statusTicksOf('working', 62, day, 840)).toMatchObject({
      about: 'limit',
      share: 0.62,
      tone: 'watch',
    });
    expect(statusTicksOf('working', 95, day, 840).tone).toBe('max');
    // Nobody reported a limit: the day stays.
    expect(statusTicksOf('working', null, day, 840).about).toBe('day');
  });

  it('are all ember while something waits for the person', () => {
    for (const mood of ['needsYou', 'approval'] as const) {
      expect(statusTicksOf(mood, 62, day, 840)).toMatchObject({ share: 1, tone: 'ember' });
    }
  });
});
