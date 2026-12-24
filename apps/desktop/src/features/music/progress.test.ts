import { describe, expect, it } from 'vitest';
import { clock, edgePath, positionAt, progressOf, reelRadius, wavePath } from './progress';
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

  it('keeps the edge line at one distance: arcs around the shape’s own corners', () => {
    const notch = { width: 300, height: 38, radius: 14, topRadius: 0, ear: 12 };
    // Starts under the ear, where the side of the notch is straight.
    expect(edgePath(notch, 3)).toBe('M3 12V24A11 11 0 0 0 14 35H286A11 11 0 0 0 297 24V12');
    // A floating one has round corners at the top too.
    expect(edgePath({ ...notch, radius: 16, topRadius: 16, ear: 0 }, 3)).toBe(
      'M16 3A13 13 0 0 0 3 16V22A13 13 0 0 0 16 35H284A13 13 0 0 0 297 22V16A13 13 0 0 0 284 3',
    );
  });

  it('draws a wave as wide as asked', () => {
    const path = wavePath(96, 48, 10, 4);
    expect(path.startsWith('M0 10')).toBe(true);
    expect(path.endsWith('96 10')).toBe(true);
  });
});
