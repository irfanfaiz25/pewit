import { describe, expect, it } from 'vitest';
import { tripEnd, tripMs, tripSteps, type TripName } from './stroll';

const TRIPS: TripName[] = ['stroll', 'peek', 'home'];

describe('the lapwing trips', () => {
  it('stays between the two slots and only moves on running steps', () => {
    for (const trip of TRIPS) {
      for (const from of ['left', 'right'] as const) {
        const steps = tripSteps(trip, from);
        let place = trip === 'home' ? Number.NaN : from === 'left' ? 0 : 1;
        for (const step of steps) {
          expect(step.at).toBeGreaterThanOrEqual(0);
          expect(step.at).toBeLessThanOrEqual(1);
          expect(step.ms).toBeGreaterThan(0);
          // A standing step never moves the bird (it would jump, as standing has no transition).
          if (step.gait === 'stand' && !Number.isNaN(place)) expect(step.at).toBe(place);
          place = step.at;
        }
        const end = tripEnd(trip, from) === 'left' ? 0 : 1;
        expect(steps.at(-1)?.at).toBe(end);
      }
    }
  });

  it('crosses on a stroll, comes back from a peek, and always runs home to the left', () => {
    expect(tripEnd('stroll', 'left')).toBe('right');
    expect(tripEnd('stroll', 'right')).toBe('left');
    expect(tripEnd('peek', 'right')).toBe('right');
    expect(tripEnd('home', 'right')).toBe('left');
    // Home starts with the run, so a trip cut short anywhere ends well.
    expect(tripSteps('home', 'right')[0]?.gait).toBe('dash');
  });

  it('mirrors a trip from the right: positions and where the bird looks', () => {
    const left = tripSteps('stroll', 'left');
    const right = tripSteps('stroll', 'right');
    expect(right).toHaveLength(left.length);
    left.forEach((step, i) => {
      expect(right[i]?.at).toBeCloseTo(1 - step.at);
      expect(right[i]?.look).toBe(
        step.look === 'left' ? 'right' : step.look === 'right' ? 'left' : null,
      );
      expect(right[i]?.moment).toBe(step.moment);
    });
  });

  it('keeps trips short: a stroll under 7 s, a peek and the run home under 4 s', () => {
    expect(tripMs('stroll')).toBeLessThan(7_000);
    expect(tripMs('peek')).toBeLessThan(4_000);
    expect(tripMs('home')).toBeLessThan(2_000);
  });
});
