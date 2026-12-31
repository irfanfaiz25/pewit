import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Mark, MarkKind } from '@/lib/ipc/findings';
import { MarkField } from './MarkField';
import { PinMark } from './PinMark';
import {
  MAX_MARKS,
  STEP,
  drawn,
  handlesOf,
  isClick,
  isPin,
  moved,
  numberMark,
  resized,
  type Handle,
  type Point,
  type Writing,
} from './marks';
import { settled } from './pins';

interface MarkCanvasProps {
  /** The picture without marks, as a `data:` address. Without one it is under the drawing already. */
  src?: string;
  width: number;
  height: number;
  marks: Mark[];
  /** With `null` a press goes through to what is under it. */
  tool: MarkKind | null;
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** One finished change (a whole drag is one). */
  onChange: (marks: Mark[]) => void;
  /** The text that is being written, if any. */
  writing: Writing | null;
  onWriting: (writing: Writing | null) => void;
  onWritten: (writing: Writing, how: 'enter' | 'left') => void;
  /** The mark that had the focus is gone, so the focus needs another place. */
  onRemoved: () => void;
  /** How the picture is seen when something else zooms it. Without it all of it is shown, in the middle. */
  view?: PictureView;
}

/** How large a point of the picture is on the screen, and where the picture starts in the drawing. */
export interface PictureView extends Point {
  scale: number;
}

/** The size of `.mark-field`, and what its outline needs, so all of it stays inside the drawing. */
const FIELD = { width: 240, height: 30, around: 5 };
const fieldAt = (at: number, room: number, size: number) =>
  Math.max(FIELD.around, Math.min(at, room - size - FIELD.around));

/** What the pointer is doing. */
type Drag =
  | { kind: 'draw'; tool: MarkKind; from: Point }
  /** A text goes where the pointer is let go. */
  | { kind: 'write' }
  | { kind: 'move'; index: number; from: Point; mark: Mark }
  | { kind: 'resize'; index: number; handle: Handle; mark: Mark };

/** The two short lines of an arrow's head, in the picture's own points (as `native/picture.rs` draws them). */
function headPath(mark: Mark, width: number, height: number, size: number): string {
  const [x1, y1, x2, y2] = [mark.x1 * width, mark.y1 * height, mark.x2 * width, mark.y2 * height];
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const side = (turn: number) =>
    `${x2 - size * Math.cos(angle + turn)} ${y2 - size * Math.sin(angle + turn)}`;
  return `M${side(0.5)}L${x2} ${y2}L${side(-0.5)}`;
}

/**
 * The picture of a finding with its marks (D-156): drag to draw with the chosen tool, drag a mark to move it, drag a
 * corner to resize it. With the keyboard each mark is a stop: the arrows move it, Shift and the arrows resize it,
 * and Delete removes it. A number and a text (D-189) are put with a click and only moved; Enter or a double click changes a
 * text.
 */
export function MarkCanvas({
  src,
  width,
  height,
  marks,
  tool,
  selected,
  onSelect,
  onChange,
  writing,
  onWriting,
  onWritten,
  onRemoved,
  view,
}: MarkCanvasProps) {
  const { t } = useTranslation();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The marks while the pointer is down; none of it counts until it is let go. */
  const [live, setLive] = useState<Mark[] | null>(null);
  /** All of it in the middle of the drawing, which is as large as the card has room for. */
  const [fitted, setFitted] = useState<PictureView>({ scale: 1, x: 0, y: 0 });
  /** With the scale, handles and lines keep their size. */
  const { scale, ...offset } = view ?? fitted;
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const shown = live ?? marks;
  /** As in the copies: covers go under everything else. */
  const order = shown
    .map((mark, index) => ({ mark, index }))
    .sort((one, other) => Number(other.mark.kind === 'cover') - Number(one.mark.kind === 'cover'));

  useLayoutEffect(() => {
    const node = svg.current;
    if (!node) return;
    const read = () => {
      const { width: w, height: h } = node.getBoundingClientRect();
      if (w <= 0 || h <= 0) return;
      const next = Math.min(w / width, h / height);
      setFitted({ scale: next, x: (w - width * next) / 2, y: (h - height * next) / 2 });
      setRoom({ width: w, height: h });
    };
    read();
    // The card also makes the drawing smaller by itself, for a message. Not every engine has this (a test page).
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    watch?.observe(node);
    window.addEventListener('resize', read);
    return () => {
      watch?.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [width, height]);

  /** Where the pointer is on the picture. */
  const pointOf = (event: PointerEvent): Point => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return {
      x: (event.clientX - box.left - offset.x) / (width * scale),
      y: (event.clientY - box.top - offset.y) / (height * scale),
    };
  };

  const settle = (mark: Mark) => settled(mark, width, height);
  const change = (index: number, { x1, y1, text }: Mark) =>
    onWriting({ index, at: { x: x1, y: y1 }, text: text ?? '' });

  const start = (event: PointerEvent, next: Drag) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    drag.current = next;
    // The pointer may leave the picture while it is down. Not every engine has this (a test page).
    svg.current?.setPointerCapture?.(event.pointerId);
  };

  const at = (event: PointerEvent): Mark[] | null => {
    const now = drag.current;
    if (!now || now.kind === 'write') return null;
    const point = pointOf(event);
    if (now.kind === 'draw') {
      return [
        ...marks,
        now.tool === 'number' ? settle(numberMark(marks, point)) : drawn(now.tool, now.from, point),
      ];
    }
    const next =
      now.kind === 'move'
        ? settle(moved(now.mark, { x: point.x - now.from.x, y: point.y - now.from.y }))
        : resized(now.mark, now.handle, point);
    return marks.map((mark, index) => (index === now.index ? next : mark));
  };

  const end = (event: PointerEvent) => {
    const now = drag.current;
    const next = at(event);
    drag.current = null;
    setLive(null);
    if (now?.kind === 'write') {
      const { x1: x, y1: y } = drawn('text', pointOf(event), pointOf(event));
      onWriting({ index: null, at: { x, y }, text: '' });
    }
    if (!now || !next || now.kind === 'write') return;
    if (now.kind === 'draw') {
      const mark = next.at(-1);
      if (!mark) return;
      if (!isPin(mark) && isClick(mark, width * scale, height * scale)) return;
      onChange(next);
      onSelect(next.length - 1);
      return;
    }
    const mark = next[now.index];
    if (!mark) return;
    if (JSON.stringify(mark) !== JSON.stringify(now.mark)) onChange(next);
    else if (tool === 'text' && mark.kind === 'text') change(now.index, mark);
  };

  const cancel = () => {
    drag.current = null;
    setLive(null);
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const mark = marks[index];
    if (!mark) return;
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      onChange(marks.filter((_, other) => other !== index));
      onSelect(null);
      onRemoved();
      return;
    }
    if (event.key === 'Enter' && !event.metaKey && mark.kind === 'text') {
      event.preventDefault();
      change(index, mark);
      return;
    }
    const by = {
      ArrowLeft: { x: -STEP, y: 0 },
      ArrowRight: { x: STEP, y: 0 },
      ArrowUp: { x: 0, y: -STEP },
      ArrowDown: { x: 0, y: STEP },
    }[event.key];
    if (by) {
      event.preventDefault();
      const next =
        event.shiftKey && !isPin(mark)
          ? resized(mark, { x: 'x2', y: 'y2' }, { x: mark.x2 + by.x, y: mark.y2 + by.y })
          : settle(moved(settle(mark), by));
      onChange(marks.map((other, at) => (at === index ? next : other)));
    }
  };

  const px = 1 / scale;
  const chosen = selected === null ? undefined : shown[selected];
  return (
    <div className="mark-drawing" data-own-pointer data-idle={tool === null || undefined}>
      <svg
        ref={svg}
        viewBox={
          view
            ? [-view.x, -view.y, room.width, room.height].map((side) => side / scale).join(' ')
            : `0 0 ${width} ${height}`
        }
        role="group"
        aria-label={t('findings.card.picture')}
        className="mark-canvas h-full w-full touch-none select-none"
        onPointerDown={(event) => {
          // A press beside a text that is being written only ends the writing.
          if (writing) return;
          onSelect(null);
          if (tool === null || marks.length >= MAX_MARKS) return;
          start(
            event,
            tool === 'text' ? { kind: 'write' } : { kind: 'draw', tool, from: pointOf(event) },
          );
        }}
        onPointerMove={(event) => {
          if (drag.current) setLive(at(event));
        }}
        onPointerUp={end}
        onPointerCancel={cancel}
      >
        {src && <image href={src} width={width} height={height} />}
        {order.map(({ mark, index }) => {
          if (writing?.index === index) return null;
          const box = {
            x: Math.min(mark.x1, mark.x2) * width,
            y: Math.min(mark.y1, mark.y2) * height,
            width: Math.abs(mark.x2 - mark.x1) * width,
            height: Math.abs(mark.y2 - mark.y1) * height,
          };
          const line = `M${mark.x1 * width} ${mark.y1 * height}L${mark.x2 * width} ${mark.y2 * height}`;
          const ordinal = marks.slice(0, index + 1).filter((one) => one.kind === mark.kind).length;
          return (
            <g
              key={index}
              tabIndex={0}
              role="button"
              aria-label={t(`findings.card.mark.${mark.kind}`, {
                number: mark.number ?? Math.max(1, ordinal),
                text: mark.text,
              })}
              aria-describedby={isPin(mark) ? 'pin-keys' : 'mark-keys'}
              aria-pressed={index === selected}
              className="mark"
              data-kind={mark.kind}
              data-index={index}
              data-selected={index === selected || undefined}
              onFocus={() => onSelect(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              onPointerDown={(event) => {
                // The text that is being written may go when it is left, and then every number after it is another mark's.
                if (writing) return;
                onSelect(index);
                start(event, { kind: 'move', index, from: pointOf(event), mark: settle(mark) });
              }}
              onDoubleClick={() => mark.kind === 'text' && change(index, mark)}
            >
              {isPin(mark) ? (
                <PinMark {...{ mark, width, height, px }} selected={index === selected} />
              ) : mark.kind === 'arrow' ? (
                <>
                  <path d={line} strokeWidth={18 * px} className="mark-reach" />
                  <path d={line} strokeWidth={3 * px} />
                  <path d={headPath(mark, width, height, 13 * px)} strokeWidth={3 * px} />
                </>
              ) : (
                <rect {...box} rx={mark.kind === 'box' ? 3 * px : 0} strokeWidth={3 * px} />
              )}
            </g>
          );
        })}
        {!writing &&
          chosen &&
          selected !== null &&
          handlesOf(chosen).map((handle) => (
            <circle
              key={`${handle.x}${handle.y}`}
              cx={chosen[handle.x] * width}
              cy={chosen[handle.y] * height}
              r={5 * px}
              strokeWidth={2 * px}
              className="mark-handle"
              data-testid={`handle-${handle.x}-${handle.y}`}
              onPointerDown={(event) =>
                start(event, { kind: 'resize', index: selected, handle, mark: chosen })
              }
            />
          ))}
      </svg>
      {writing && (
        <MarkField
          text={writing.text}
          left={fieldAt(offset.x + writing.at.x * width * scale, room.width, FIELD.width)}
          top={fieldAt(offset.y + writing.at.y * height * scale, room.height, FIELD.height)}
          onText={(text) => onWriting({ ...writing, text })}
          onDone={(how) => onWritten(writing, how)}
          onCancel={() => onWriting(null)}
        />
      )}
      <p id="mark-keys" className="sr-only">
        {t('findings.card.markKeys')}
      </p>
      <p id="pin-keys" className="sr-only">
        {t('findings.card.pinKeys')}
      </p>
    </div>
  );
}
