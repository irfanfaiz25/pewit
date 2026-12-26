import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Mark, MarkKind } from '@/lib/ipc/findings';
import {
  MAX_MARKS,
  STEP,
  drawn,
  handlesOf,
  isClick,
  moved,
  resized,
  type Handle,
  type Point,
} from './marks';

interface MarkCanvasProps {
  /** The picture without marks, as a `data:` address. */
  src: string;
  width: number;
  height: number;
  marks: Mark[];
  tool: MarkKind;
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** One finished change (a whole drag is one). */
  onChange: (marks: Mark[]) => void;
  /** The mark that had the focus is gone, so the focus needs another place. */
  onRemoved: () => void;
}

/** What the pointer is doing. */
type Drag =
  | { kind: 'draw'; from: Point }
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
 * and Delete removes it.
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
  onRemoved,
}: MarkCanvasProps) {
  const { t } = useTranslation();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The marks while the pointer is down; none of it counts until it is let go. */
  const [live, setLive] = useState<Mark[] | null>(null);
  /** Points of the screen per point of the picture, so handles and lines keep their size. */
  const [scale, setScale] = useState(1);
  const shown = live ?? marks;

  useLayoutEffect(() => {
    const node = svg.current;
    if (!node) return;
    const read = () => {
      const { width: w, height: h } = node.getBoundingClientRect();
      if (w > 0 && h > 0) setScale(Math.min(w / width, h / height));
    };
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, [width, height]);

  /** Where the pointer is on the picture. The picture is centred in the drawing with its own proportions. */
  const pointOf = useCallback(
    (event: PointerEvent): Point => {
      const box = svg.current?.getBoundingClientRect();
      if (!box) return { x: 0, y: 0 };
      const left = box.left + (box.width - width * scale) / 2;
      const top = box.top + (box.height - height * scale) / 2;
      return {
        x: (event.clientX - left) / (width * scale),
        y: (event.clientY - top) / (height * scale),
      };
    },
    [width, height, scale],
  );

  const start = (event: PointerEvent, next: Drag) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    drag.current = next;
    // The pointer may leave the picture while it is down. Not every engine has this (a test page).
    svg.current?.setPointerCapture?.(event.pointerId);
  };

  const at = (event: PointerEvent): Mark[] | null => {
    const now = drag.current;
    if (!now) return null;
    const point = pointOf(event);
    if (now.kind === 'draw') return [...marks, drawn(tool, now.from, point)];
    const next =
      now.kind === 'move'
        ? moved(now.mark, { x: point.x - now.from.x, y: point.y - now.from.y })
        : resized(now.mark, now.handle, point);
    return marks.map((mark, index) => (index === now.index ? next : mark));
  };

  const end = (event: PointerEvent) => {
    const now = drag.current;
    const next = at(event);
    drag.current = null;
    setLive(null);
    if (!now || !next) return;
    if (now.kind === 'draw') {
      const mark = next.at(-1);
      if (!mark || isClick(mark, width * scale, height * scale)) return;
      onChange(next);
      onSelect(next.length - 1);
      return;
    }
    const mark = next[now.index];
    if (mark && JSON.stringify(mark) !== JSON.stringify(now.mark)) onChange(next);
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
    const by = {
      ArrowLeft: { x: -STEP, y: 0 },
      ArrowRight: { x: STEP, y: 0 },
      ArrowUp: { x: 0, y: -STEP },
      ArrowDown: { x: 0, y: STEP },
    }[event.key];
    if (by) {
      event.preventDefault();
      const next = event.shiftKey
        ? resized(mark, { x: 'x2', y: 'y2' }, { x: mark.x2 + by.x, y: mark.y2 + by.y })
        : moved(mark, by);
      onChange(marks.map((other, at) => (at === index ? next : other)));
    }
  };

  const px = 1 / scale;
  const chosen = selected === null ? undefined : shown[selected];
  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={t('findings.card.picture')}
      className="mark-canvas h-full w-full touch-none select-none"
      onPointerDown={(event) => {
        onSelect(null);
        if (marks.length >= MAX_MARKS) return;
        start(event, { kind: 'draw', from: pointOf(event) });
      }}
      onPointerMove={(event) => {
        if (drag.current) setLive(at(event));
      }}
      onPointerUp={end}
      onPointerCancel={cancel}
    >
      <image href={src} width={width} height={height} />
      {shown.map((mark, index) => {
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
            aria-label={t(`findings.card.mark.${mark.kind}`, { number: Math.max(1, ordinal) })}
            aria-describedby="mark-keys"
            aria-pressed={index === selected}
            className="mark"
            data-kind={mark.kind}
            data-selected={index === selected || undefined}
            onFocus={() => onSelect(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onPointerDown={(event) => {
              onSelect(index);
              start(event, { kind: 'move', index, from: pointOf(event), mark });
            }}
          >
            {mark.kind === 'arrow' ? (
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
      {chosen &&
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
  );
}
