import type { Moment, Trip } from './mood';

/**
 * The lapwing's trips along the pill (D-127), as pure scripts. A lapwing moves like a plover: a short run, a stop, a
 * peck, another run. Positions are a share of the way from the left slot (0) to the right slot (1); `Lapwing` turns
 * them into a transform, so a script knows nothing of pixels. Under a hardware notch the middle of a trip is hidden by
 * the camera housing; on a floating pill the bird is seen walking through it, so a script never jumps.
 */

export type Side = 'left' | 'right';

/** How a step moves: a run with little steps (`dash`), a run into the notch (`dive`), or standing (`stand`). */
export type Gait = 'dash' | 'dive' | 'stand';

export interface Step {
  /**
   * Where the bird is at the end of the step, 0 (left slot) to 1 (right slot). A standing step keeps the place of the
   * step before it.
   */
  at: number;
  /** How long the step takes. */
  ms: number;
  gait: Gait;
  /** Where the bird faces; null is towards the person. */
  look: Side | null;
  /** A moment that starts with the step. */
  moment?: Moment;
}

/** Every trip and the run home, written from the left side; `tripSteps` mirrors them for the right. */
export type TripName = Trip | 'home';

const STROLL: Step[] = [
  { at: 0, ms: 450, gait: 'stand', look: 'right' },
  { at: 0.06, ms: 520, gait: 'dash', look: 'right' },
  { at: 0.06, ms: 650, gait: 'stand', look: 'right', moment: 'peck' },
  { at: 0.06, ms: 350, gait: 'stand', look: 'right', moment: 'crest' },
  { at: 0.3, ms: 650, gait: 'dive', look: 'right' },
  { at: 0.88, ms: 1_500, gait: 'dash', look: 'right' },
  { at: 0.88, ms: 600, gait: 'stand', look: 'left' },
  { at: 0.88, ms: 400, gait: 'stand', look: 'right' },
  { at: 1, ms: 380, gait: 'dash', look: 'right' },
  { at: 1, ms: 500, gait: 'stand', look: null, moment: 'shake' },
];

const PEEK: Step[] = [
  { at: 0, ms: 400, gait: 'stand', look: 'right' },
  { at: 0.2, ms: 600, gait: 'dash', look: 'right' },
  { at: 0.2, ms: 900, gait: 'stand', look: 'right', moment: 'peck' },
  { at: 0.2, ms: 300, gait: 'stand', look: 'left' },
  { at: 0, ms: 700, gait: 'dash', look: 'left' },
  { at: 0, ms: 300, gait: 'stand', look: null },
];

/**
 * Something needs the right side (a badge) or the bird's attention: a quick run back to the left slot. It starts with
 * the run, so it works from wherever a cut-short trip left the bird.
 */
const HOME: Step[] = [
  { at: 0, ms: 1_100, gait: 'dash', look: 'left' },
  { at: 0, ms: 250, gait: 'stand', look: null },
];

const SCRIPTS: Record<TripName, Step[]> = { stroll: STROLL, peek: PEEK, home: HOME };

const mirror = (side: Side | null): Side | null =>
  side === 'left' ? 'right' : side === 'right' ? 'left' : null;

/** The steps of a trip started on `from`. Home always ends on the left, where the bird lives. */
export function tripSteps(trip: TripName, from: Side): Step[] {
  const steps = SCRIPTS[trip];
  if (trip === 'home' || from === 'left') return steps;
  return steps.map((step) => ({ ...step, at: 1 - step.at, look: mirror(step.look) }));
}

/** Where the bird is once a trip is over: a stroll crosses, a peek comes back, home is the left slot. */
export function tripEnd(trip: TripName, from: Side): Side {
  if (trip === 'home') return 'left';
  if (trip === 'peek') return from;
  return from === 'left' ? 'right' : 'left';
}

/** How long a whole trip takes. */
export function tripMs(trip: TripName): number {
  return SCRIPTS[trip].reduce((total, step) => total + step.ms, 0);
}
