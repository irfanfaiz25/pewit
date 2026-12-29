import { copyOf, measured, pinOf } from './pins';
import type { Mark } from '@/lib/ipc/findings';

interface PinMarkProps {
  mark: Mark;
  /** The picture's size. */
  width: number;
  height: number;
  selected: boolean;
  /** Points of the picture per point of the screen. */
  px: number;
}

/** A number or a text on the picture, as `native/draw_marks.rs` draws it into the copies (D-189). */
export function PinMark({ mark, width, height, selected, px }: PinMarkProps) {
  const copy = copyOf(width, height);
  const pin = pinOf(mark, copy.width, copy.height, measured);
  if (!pin) return null;
  const around = (inset: number) => ({
    x: pin.x + inset,
    y: pin.y + inset,
    width: Math.max(0, pin.width - 2 * inset),
    height: Math.max(0, pin.height - 2 * inset),
    rx: Math.max(0, pin.corner - inset),
  });
  const gap = (3 * px) / copy.scale;
  return (
    <g className="mark-pin" transform={`scale(${copy.scale})`}>
      {selected && (
        <rect {...around(-gap)} strokeWidth={(2 * px) / copy.scale} className="mark-chosen" />
      )}
      <rect {...around(0)} className="mark-edge" />
      <rect {...around(pin.edge)} className="mark-ground" />
      {pin.lines.map((line, row) => (
        <text
          key={row}
          x={line.x}
          y={line.baseline}
          fontSize={pin.size}
          // The screen spaces small letters further apart; on the copy they are as wide as this.
          textLength={line.width || undefined}
          lengthAdjust="spacingAndGlyphs"
        >
          {line.text}
        </text>
      ))}
    </g>
  );
}
