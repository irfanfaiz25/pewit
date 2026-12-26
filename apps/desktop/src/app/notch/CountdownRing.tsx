import type { CSSProperties } from 'react';

/** The ring moves ten times a second: smooth at this size, and far fewer repaints than every frame (D-135). */
const STEP_MS = 100;

interface CountdownRingProps {
  /** How long the message stays. */
  stayMs: number;
  /** Ember when the message needs the person, paper white when it only tells something (D-148). */
  tone: 'ember' | 'paper';
  /** The pointer is on the message, so its time stands still. */
  held: boolean;
}

/** The time a message has left, as a ring around its art that runs out (D-154). Decorative. */
export function CountdownRing({ stayMs, tone, held }: CountdownRingProps) {
  const steps = Math.max(1, Math.round(stayMs / STEP_MS));
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 44 44"
      className="island-ring"
      data-tone={tone}
      style={{ '--stay': `${stayMs}ms`, '--steps': steps } as CSSProperties}
    >
      <circle className="island-ring-rest" cx="22" cy="22" r="20.75" />
      <circle
        className="island-ring-left"
        cx="22"
        cy="22"
        r="20.75"
        pathLength="100"
        style={{ animationPlayState: held ? 'paused' : 'running' }}
      />
    </svg>
  );
}
