import type { CSSProperties } from 'react';
import type { Loop, Moment, Mood } from './mood';
import type { Gait, Side } from './stroll';

interface LapwingProps {
  mood: Mood;
  /** A one-off motion playing now, if any. */
  moment: Moment | null;
  /** The loop of the mood, or none (paused, Reduce Motion, a trip, or a mood without one). */
  loop: Loop | null;
  /** One drop of sweat: the 5 hour window is nearly used. */
  sweat: boolean;
  /** Draw the mood's pose without any motion (Reduce Motion, or the bird holds still). */
  still: boolean;
  /** Where it stands: 0 is its own slot, 1 the far one, `span` px to the right. */
  at?: number;
  /** How far the far slot is, in px (the pill's width between the two slots). */
  span?: number;
  /** How long the move to `at` takes; 0 is no move. */
  moveMs?: number;
  gait?: Gait;
  /** Where it faces; null is towards the person. */
  look?: Side | null;
  /** Height in px; the width follows (the drawing is square). */
  size?: number;
}

/**
 * The lapwing (D-125, D-127): Pewit's namesake, hand-drawn for 16 to 24 px and facing the person, so a glance or a
 * blink reads at that size. Round slate body with green-sheened wings, cream face and belly, two eyes with a light,
 * a swept-back crest, clay beak and feet. Poses and motions are CSS on the parts (`index.css`, `.lapwing`), driven by
 * data attributes; only `transform` and `opacity` change. The walker around it carries the bird along the pill.
 * Decorative: what it shows is said in Home and in the notch's label.
 */
export function Lapwing({
  mood,
  moment,
  loop,
  sweat,
  still,
  at = 0,
  span = 0,
  moveMs = 0,
  gait = 'stand',
  look = null,
  size = 22,
}: LapwingProps) {
  const walker: CSSProperties = {
    transform: `translateX(${Math.round(at * span)}px)`,
    transition: moveMs > 0 && !still ? `transform ${moveMs}ms var(--mascot-ease-${gait})` : 'none',
  };
  return (
    <span className="lapwing-walker block" style={walker}>
      <span
        aria-hidden="true"
        className="lapwing"
        style={{ width: size, height: size }}
        data-mood={mood}
        data-moment={still ? undefined : (moment ?? undefined)}
        data-loop={still ? undefined : (loop ?? undefined)}
        data-gait={still || gait === 'stand' ? undefined : gait}
        data-look={look ?? undefined}
        data-still={still ? 'true' : undefined}
      >
        {/*
          Two layers of HTML, each a small SVG, so that the motions that loop (pecking, nodding, the waddle) move a
          whole layer with `transform` and are done by the compositor. An animation on a part inside an SVG is not
          composited in WebKit: it repainted the page every frame and cost about 7% of a core while an agent worked
          (D-135). Only short, one-off motions (a blink, the crest) still move parts inside an SVG.
        */}
        <span className="lapwing-layer lapwing-body">
          <span className="lapwing-layer lapwing-back">
            <svg viewBox="0 0 24 24" focusable="false">
              <path
                className="lapwing-foot-left"
                d="M10 20.6v2"
                stroke="var(--accent-fill)"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
              <path
                className="lapwing-foot-right"
                d="M14 20.6v2"
                stroke="var(--accent-fill)"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
              <ellipse cx="12" cy="16" rx="7" ry="5.6" fill="var(--mascot-back)" />
              {/* Wings, with the green sheen */}
              <path
                d="M5.4 15.2c-.8 2 .2 4.2 2.2 4.8-.3-1.8-.4-3.4.2-5zM18.6 15.2c.8 2-.2 4.2-2.2 4.8.3-1.8.4-3.4-.2-5z"
                fill="var(--mascot-sheen)"
              />
              <ellipse cx="12" cy="17.1" rx="4.4" ry="4.1" fill="var(--mascot-belly)" />
              {/* Crumbs that fly while it pecks */}
              <circle
                className="lapwing-crumb"
                cx="10.5"
                cy="23"
                r="0.7"
                fill="var(--mascot-belly)"
              />
              <circle
                className="lapwing-crumb lapwing-crumb-late"
                cx="13.5"
                cy="23.2"
                r="0.6"
                fill="var(--accent-fill)"
              />
            </svg>
          </span>
          <span className="lapwing-layer lapwing-head">
            <svg viewBox="0 0 24 24" focusable="false">
              {/* Crest: two swept-back feathers */}
              <g className="lapwing-crest">
                <path
                  d="M12 4.6c-.2-2.2 1.4-3.9 3.8-4.1-1.6.9-2.4 2.3-2.6 4.1z"
                  fill="var(--mascot-back)"
                />
                <path
                  d="M12.6 4.8c.6-1.5 2-2.3 3.6-2.1-1.2.5-2 1.2-2.4 2.3z"
                  fill="var(--mascot-back)"
                  opacity="0.8"
                />
              </g>
              <circle cx="12" cy="9.4" r="5" fill="var(--mascot-back)" />
              <g className="lapwing-face">
                <ellipse cx="12" cy="10.6" rx="3.7" ry="3" fill="var(--mascot-belly)" />
                <g className="lapwing-eyes">
                  <circle cx="10" cy="9.3" r="1.25" fill="var(--mascot-eye)" />
                  <circle cx="14" cy="9.3" r="1.25" fill="var(--mascot-eye)" />
                  <circle cx="10.4" cy="8.9" r="0.4" fill="var(--mascot-light)" />
                  <circle cx="14.4" cy="8.9" r="0.4" fill="var(--mascot-light)" />
                </g>
                <path d="M11 11.2h2l-1 1.6z" fill="var(--accent-fill)" />
              </g>
            </svg>
          </span>
        </span>
        {/* Accessories: shown by the mood, never animated in a loop */}
        <span className="lapwing-layer">
          <svg viewBox="0 0 24 24" focusable="false">
            <path
              className="lapwing-drop"
              d="M18.6 3.3c.9 1.1 1.3 1.8 1.3 2.4a1.3 1.3 0 0 1-2.6 0c0-.6.4-1.3 1.3-2.4z"
              fill="var(--mascot-drop)"
              opacity={sweat && mood !== 'sleep' ? 1 : 0}
            />
            <path
              className="lapwing-z"
              d="M17.4 2.2h2.4l-2.4 2.6h2.4"
              fill="none"
              stroke="var(--mascot-belly)"
              strokeWidth="0.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={mood === 'sleep' ? 0.7 : 0}
            />
          </svg>
        </span>
      </span>
    </span>
  );
}
