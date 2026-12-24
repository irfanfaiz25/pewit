import { describe, expect, it } from 'vitest';
import { clock, positionAt, progressOf, reelRadius, trackTicks, waveTicks } from './progress';
import { aTrack } from '@/test/music';

describe('the place in a track', () => {
  it('counts on from the last report while playing, at the player’s speed', () => {
    const track = aTrack({ positionMs: 10_000, atMs: 1000 });
    expect(positionAt(track, 6000)).toBe(15_000);
    expect(positionAt({ ...track, rate: 2 }, 6000)).toBe(20_000);
    expect(positionAt({ ...track, playing: false }, 6000)).toBe(10_000);
  });

  it('stays inside the track, also with a clock that went back', () => {
    const track = aTrack({ positionMs: 199_000, atMs: 5000 });
    expect(positionAt(track, 60_000)).toBe(200_000);
    expect(positionAt(track, 0)).toBe(199_000);
    expect(positionAt(aTrack({ positionMs: -5, playing: false }), 0)).toBe(0);
  });

  it('has no share when the length is not known, as for a live stream', () => {
    const live = aTrack({ durationMs: null, positionMs: 9_000_000, atMs: 0 });
    expect(positionAt(live, 1000)).toBe(9_001_000);
    expect(progressOf(live, 9_001_000)).toBeNull();
    expect(progressOf(aTrack({ durationMs: 0 }), 5)).toBeNull();
    expect(progressOf(aTrack(), 50_000)).toBe(0.25);
  });

  it('writes the time, with hours only from an hour on', () => {
    expect([0, 7_999, 187_000, 3_729_000, -4].map(clock)).toEqual([
      '0:00',
      '0:07',
      '3:07',
      '1:02:09',
      '0:00',
    ]);
  });
});

describe('the shapes the looks draw', () => {
  it('keeps the tape of both reels together the same amount', () => {
    const area = (share: number) => reelRadius(10, 30, share) ** 2 - 100;
    expect(area(0.3) + area(0.7)).toBeCloseTo(800);
    expect(reelRadius(10, 30, 0)).toBe(10);
    expect(reelRadius(10, 30, 2)).toBe(30);
  });

  it('has a tick for every two seconds, and no more than there is room for', () => {
    expect(trackTicks(200_000, 150)).toBe(100);
    expect(trackTicks(3_600_000, 150)).toBe(150);
    expect(trackTicks(900, 150)).toBe(1);
    // A live stream has no length: a full row of ticks, none of them lit.
    expect(trackTicks(null, 150)).toBe(150);
  });

  it('draws a wave out of ticks that never leave its height', () => {
    const path = waveTicks(2, 40, 10, 1);
    expect(path.match(/M/g)).toHaveLength(38);
    const ends = [...path.matchAll(/V([\d.]+)/g)].map((match) => Number(match[1]));
    expect(Math.max(...ends)).toBeLessThanOrEqual(10);
    expect(Math.min(...ends)).toBeGreaterThan(3);
  });
});
