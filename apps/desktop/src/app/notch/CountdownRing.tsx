import type { CSSProperties } from 'react';

interface CountdownRingProps {
  /** How long the message stays. */
  stayMs: number;
  /** Ember when the message needs the person, paper white when it only tells something (D-148). */
  tone: 'ember' | 'paper';
  /** The pointer is on the message, so its time stands still. */
  held: boolean;
}

/**
 * The time a message has left, as a ring around its art that runs out (D-154). Decorative. Each half of the ring turns behind
 * an edge that hides it, the left one first: only `transform` moves, so it is smooth without a repaint per frame (D-135).
 */
export function CountdownRing({ stayMs, tone, held }: CountdownRingProps) {
  return (
    <span
      aria-hidden="true"
      className="island-ring"
      data-tone={tone}
      data-held={held}
      style={{ '--stay': `${stayMs}ms` } as CSSProperties}
    >
      <span className="island-ring-half" data-side="left">
        <span className="island-ring-left" />
      </span>
      <span className="island-ring-half" data-side="right">
        <span className="island-ring-left" />
      </span>
    </span>
  );
}
