import type { ReactNode } from 'react';
import { DIAL, litCount, markerPath, ringPath, type RingShape } from './geometry';

/** What a lit tick means (D-148): `ember` needs you or runs, `ok` to `max` is a level of use, `paper` is the rest. */
export type TickTone = 'paper' | 'ember' | 'ok' | 'watch' | 'high' | 'max';

export interface DialRing extends RingShape {
  /** How much is lit, 0 to 1. */
  share: number;
  tone: TickTone;
  /** Thickness of a tick, in the dial's units. */
  weight?: number;
  /** How much of the time has gone by, 0 to 1: a white marker. Left out when it is not known. */
  clock?: number | null;
}

interface TickDialProps {
  /** Width and height in px. */
  size: number;
  rings: readonly DialRing[];
  /** What the dial says, for a screen reader. Without it the dial is decorative and the words beside it say it. */
  label?: string;
  /** What stands in the middle. */
  children?: ReactNode;
  /** A soft light behind the lit ticks. */
  glow?: boolean;
}

const VIEW = `0 0 ${DIAL} ${DIAL}`;
const WEIGHT = 3;

/** Rings of ticks: the lit ones say how much, the marker says where the clock is. */
export function TickDial({ size, rings, label, children, glow = true }: TickDialProps) {
  const lit = rings.map((ring) => ({
    tone: ring.tone,
    width: ring.weight ?? WEIGHT,
    path: ringPath(ring, 0, litCount(ring.count, ring.share)),
  }));
  const draw = () =>
    lit.map((ring, index) => (
      <path
        key={index}
        className="tick-lit"
        data-tone={ring.tone}
        d={ring.path}
        strokeWidth={ring.width}
      />
    ));
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label}
      className="relative shrink-0"
      style={{ width: size, height: size }}
    >
      {glow && (
        <svg aria-hidden="true" viewBox={VIEW} className="ticks tick-glow absolute inset-0">
          {draw()}
        </svg>
      )}
      <svg aria-hidden="true" viewBox={VIEW} className="ticks absolute inset-0">
        {rings.map((ring, index) => (
          <path
            key={index}
            className="tick-rest"
            d={ringPath(ring, litCount(ring.count, ring.share))}
            strokeWidth={ring.weight ?? WEIGHT}
          />
        ))}
        <g className="tick-sweep-round">{draw()}</g>
        {rings.map((ring, index) =>
          ring.clock === undefined || ring.clock === null ? null : (
            <path
              key={index}
              className="tick-clock"
              data-testid="tick-clock"
              d={markerPath(ring, ring.clock)}
              strokeWidth={WEIGHT + 0.4}
            />
          ),
        )}
      </svg>
      {children !== undefined && (
        <div
          aria-hidden={label ? 'true' : undefined}
          className="absolute inset-0 grid place-content-center justify-items-center text-center"
        >
          {children}
        </div>
      )}
    </div>
  );
}
