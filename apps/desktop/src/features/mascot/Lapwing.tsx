import type { Loop, Moment, Mood } from './mood';

interface LapwingProps {
  mood: Mood;
  /** A one-off motion playing now, if any. */
  moment: Moment | null;
  /** The loop of the mood, or none (paused, Reduce Motion, or a mood without one). */
  loop: Loop | null;
  /** One drop of sweat: the 5 hour window is nearly used. */
  sweat: boolean;
  /** Draw the mood's pose without any motion (Reduce Motion, or the bird holds still). */
  still: boolean;
  /** Height in px; the width follows (the drawing is square). */
  size?: number;
}

/**
 * The lapwing (D-125): Pewit's namesake, hand-drawn for 16 to 24 px. Round body, swept-back crest, slate back, cream
 * face and belly, clay beak and feet. Poses and motions are CSS on the parts (`index.css`, `.lapwing`), driven by data
 * attributes, and only `transform` and `opacity` change. Decorative: the state it shows is in Home and the notch label.
 */
export function Lapwing({ mood, moment, loop, sweat, still, size = 22 }: LapwingProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className="lapwing block overflow-visible"
      data-mood={mood}
      data-moment={still ? undefined : (moment ?? undefined)}
      data-loop={still ? undefined : (loop ?? undefined)}
      data-still={still ? 'true' : undefined}
    >
      <g className="lapwing-body">
        {/* Feet */}
        <path
          d="M10.6 20.2v2.3M14 20.4v2.1"
          stroke="var(--accent-fill)"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        {/* Back, belly and wing */}
        <ellipse cx="13.4" cy="15.2" rx="7.9" ry="5.9" fill="var(--mascot-back)" />
        <ellipse cx="11.6" cy="16.6" rx="6" ry="4.3" fill="var(--mascot-belly)" />
        <path
          d="M12.6 13.4c2.6-1.9 6.4-1.6 8.6.4-1.4 2.4-4.4 3.6-7.2 3-1.2-.9-1.7-2.2-1.4-3.4z"
          fill="var(--mascot-sheen)"
        />
        <g className="lapwing-head">
          {/* Crest: two swept-back feathers */}
          <g className="lapwing-crest">
            <path
              d="M9.6 4.6c.9-2.4 3.4-3.6 5.8-3-1.9.4-3.4 1.6-4.2 3.3z"
              fill="var(--mascot-back)"
            />
            <path
              d="M10.4 4.9c1.3-1.6 3.6-2.1 5.4-1.2-1.7 0-3.2.7-4.3 1.9z"
              fill="var(--mascot-back)"
              opacity="0.8"
            />
          </g>
          <circle cx="9.4" cy="8.8" r="4.5" fill="var(--mascot-back)" />
          <ellipse cx="8.5" cy="9.6" rx="3.3" ry="2.9" fill="var(--mascot-belly)" />
          {/* Beak */}
          <path d="M5.1 9.3 2.7 10.1l2.5.7z" fill="var(--accent-fill)" />
          <g className="lapwing-eye">
            <circle cx="7.8" cy="8.9" r="0.95" fill="var(--mascot-eye)" />
          </g>
        </g>
      </g>
      {/* Accessories: shown by the mood, never animated in a loop */}
      <path
        className="lapwing-drop"
        d="M15.6 4.3c.9 1.1 1.3 1.8 1.3 2.4a1.3 1.3 0 0 1-2.6 0c0-.6.4-1.3 1.3-2.4z"
        fill="var(--mascot-drop)"
        opacity={sweat && mood !== 'sleep' ? 1 : 0}
      />
      <path
        className="lapwing-z"
        d="M16.4 3.2h2.4l-2.4 2.6h2.4"
        fill="none"
        stroke="var(--mascot-belly)"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={mood === 'sleep' ? 0.7 : 0}
      />
    </svg>
  );
}
