import type { Ambience } from './ambience';

interface PillAmbienceProps {
  ambience: Ambience | null;
  /** The work's clouds turn a dim blue at night. */
  night: boolean;
  /** Colour without movement: Reduce Motion, or the bird holds still (locked, Low Power Mode, unseen). */
  still: boolean;
}

/**
 * The pill's moving background (D-128): three soft clouds drifting through the pill while an agent works (warmer and
 * slower while it needs you), one sheen that sweeps across when the work is done, nothing at rest. It fills the whole
 * pill, under its content, so a notched Mac sees it on both wings. Only `transform` and `opacity` animate (CSS in
 * `index.css`, `.pill-ambience`). Decorative and hidden from VoiceOver.
 */
export function PillAmbience({ ambience, night, still }: PillAmbienceProps) {
  if (!ambience) return null;
  return (
    <div
      aria-hidden="true"
      className="pill-ambience pointer-events-none absolute inset-0 overflow-hidden"
      data-tone={ambience}
      data-night={night && ambience === 'work' ? 'true' : undefined}
      data-still={still ? 'true' : undefined}
    >
      {ambience === 'done' ? (
        <i className="pill-ambience-sheen" />
      ) : (
        <>
          <i className="pill-ambience-cloud pill-ambience-cloud-1" />
          <i className="pill-ambience-cloud pill-ambience-cloud-2" />
          <i className="pill-ambience-cloud pill-ambience-cloud-3" />
        </>
      )}
    </div>
  );
}
