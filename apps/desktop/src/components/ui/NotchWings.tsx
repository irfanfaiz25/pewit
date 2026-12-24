import type { ReactNode } from 'react';
import { litCount } from './ticks/geometry';
import type { TickTone } from './ticks/TickDial';
import { TickRow } from './ticks/TickRow';

interface NotchWingsProps {
  /** The width of the camera housing in the middle, where nothing can be seen. */
  gap: number;
  left: ReactNode;
  right: ReactNode;
  /** How much of the ticks is lit, 0 to 1. */
  share: number;
  tone?: TickTone;
  /** What the ticks are about, for tests. */
  about: string;
}

/** Ticks under one wing: as many as fit under its words at the usual distance. */
export const WING_TICKS = 12;

/**
 * The strip around a real notch (D-149): two wings, each with its words and half of the ticks right under them. The
 * run of ticks goes on from the left wing to the right one, so no part of it is behind the camera housing.
 */
export function NotchWings({ gap, left, right, share, tone, about }: NotchWingsProps) {
  const lit = litCount(2 * WING_TICKS, share);
  const wing = (from: number) => (
    <TickRow
      count={WING_TICKS}
      share={Math.max(0, lit - from) / WING_TICKS}
      tone={tone}
      height={6}
    />
  );
  return (
    <div
      className="grid h-full"
      style={{ gridTemplateColumns: `minmax(0,1fr) ${gap}px minmax(0,1fr)` }}
      data-testid="peek-ticks"
      data-about={about}
    >
      <div className="relative min-w-0">
        <div className="absolute top-0 right-1 bottom-2.5 left-3 flex items-center">{left}</div>
        <div className="absolute right-2 bottom-1 left-3">{wing(0)}</div>
      </div>
      <span />
      <div className="relative min-w-0">
        <div className="absolute top-0 right-3 bottom-2.5 left-1 flex items-center justify-end">
          {right}
        </div>
        <div className="absolute right-3 bottom-1 left-2">{wing(WING_TICKS)}</div>
      </div>
    </div>
  );
}
