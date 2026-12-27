import type { ReactNode } from 'react';
import {
  ARC_HEIGHT,
  ARC_WIDTH,
  arcMark,
  arcTicks,
  markerBox,
  middleBox,
  namePlace,
  type ArcRange,
} from './arc';

export interface ArcMark {
  key: string;
  /** Minutes, on the same clock as the range. */
  at: number;
  /** What stands beside it; a mark without one is only a longer tick. */
  name?: string;
  time?: string;
  /** The one that comes next: ember. */
  next?: boolean;
}

interface TickArcProps {
  range: ArcRange;
  /** Now, in minutes: the ticks up to it are lit and the marker stands there. */
  now: number;
  marks: readonly ArcMark[];
  /** What walks along the arc, `MARKER_SIZE` wide and high. */
  marker: ReactNode;
  /** The words in the middle. */
  children: ReactNode;
}

/**
 * A stretch of the day as an arc of clock ticks (D-148): the time that has gone by is lit and marks stand at the times that
 * matter. Decorative: whoever draws it says the same in words.
 */
export function TickArc({ range, now, marks, marker, children }: TickArcProps) {
  const times = marks.map((mark) => mark.at);
  const bird = markerBox(range, now);
  return (
    <div
      aria-hidden="true"
      className="relative shrink-0"
      style={{ width: ARC_WIDTH, height: ARC_HEIGHT }}
    >
      <svg
        viewBox={`0 0 ${ARC_WIDTH} ${ARC_HEIGHT}`}
        className="ticks ticks-arc absolute inset-0"
        data-testid="tick-arc"
      >
        <path className="tick-rest" d={arcTicks(range, times, (at) => at > now)} />
        <path className="tick-lit tick-sweep-round" d={arcTicks(range, times, (at) => at <= now)} />
        {marks.map((mark) => (
          <path
            key={mark.key}
            className={mark.next || mark.at <= now ? 'tick-lit' : 'tick-rest'}
            data-tone={mark.next ? 'ember' : undefined}
            d={arcMark(range, mark.at)}
          />
        ))}
      </svg>
      {marks.map((mark) => {
        if (!mark.name) return null;
        const place = namePlace(range, mark.at);
        return (
          <span
            key={mark.key}
            className={`absolute text-center text-[12px] leading-4 whitespace-nowrap ${
              mark.next ? 'text-clay-text font-semibold' : 'text-ink-2'
            }`}
            style={{
              left: place.left,
              top: place.top,
              transform: `translate(${place.shiftX * 100}%, ${place.shiftY * 100}%)`,
            }}
          >
            {mark.name}
            <span className={`block tabular-nums ${mark.next ? '' : 'text-ink'}`}>{mark.time}</span>
          </span>
        );
      })}
      <span
        className="absolute grid place-items-center"
        style={{ left: bird.left, top: bird.top, width: bird.width, height: bird.height }}
      >
        {marker}
      </span>
      <div className="absolute grid content-end justify-items-center text-center" style={middleBox}>
        {children}
      </div>
    </div>
  );
}
