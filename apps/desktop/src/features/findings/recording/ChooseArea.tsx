import { useEffect, useEffectEvent, useId, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import type { Area, ChooseAreaApi, RecordingStart } from '@/lib/ipc/record';
import {
  PILL,
  SIZE,
  between,
  isClick,
  isEnough,
  moved,
  pillAt,
  resized,
  sizeAt,
  windowAt,
  type Grip,
  type Point,
} from './area';

const GRIPS: readonly Grip[] = [
  { x: 0, y: -1 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  // The corners are over the edges.
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
];

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
/** How far an arrow key goes. */
const STEP = 10;
/** How many seconds there are to change the area before it records by itself. */
const COUNT = 3;

type Dragging =
  { do: 'draw'; from: Point } | { do: 'move' | 'size'; from: Point; area: Area; grip: Grip };

const placeOf = (area: Area) => ({
  left: area.x,
  top: area.y,
  width: area.width,
  height: area.height,
});
const screenSize = () => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * One display while the person chooses what to record on it (D-214), and the frame around that afterwards. It works as a
 * screenshot does: drag anywhere, or click a window, and after a short count it records. The window covers
 * the whole display; once it records, it lets every click through (`native/recording.rs`).
 */
export function ChooseArea({ api }: { api: ChooseAreaApi }) {
  const { t } = useTranslation();
  const root = useRef<HTMLElement>(null);
  const keys = useId();
  const [area, setArea] = useState<Area | null>(null);
  const [given, setGiven] = useState<RecordingStart | null>(null);
  /** What is being drawn, and where the pointer is. */
  const [drawing, setDrawing] = useState<{ area: Area; to: Point } | null>(null);
  /** The window under the pointer while there is no area. */
  const [over, setOver] = useState<Area | null>(null);
  /** The seconds until it starts by itself; `null` once the person changes the area. */
  const [left, setLeft] = useState<number | null>(null);
  /** It was started: from here on this is only a frame. */
  const [started, setStarted] = useState(false);
  const dragging = useRef<Dragging | null>(null);
  /** The other displays know that the area is here. */
  const told = useRef(false);

  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    api.start().then(
      (start) => {
        if (gone) return;
        setGiven(start);
        root.current?.focus();
      },
      () => undefined,
    );
    void api
      .onElsewhere(() => {
        setArea(null);
        setOver(null);
        setLeft(null);
      })
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      });
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);

  const cancel = () => void api.choose(null).catch(() => undefined);
  const start = () => {
    if (!area || started) return;
    setStarted(true);
    setLeft(null);
    api.choose(area).catch(() => setStarted(false));
  };

  const count = useEffectEvent(() => {
    if (left === null) return;
    if (left > 1) setLeft(left - 1);
    else start();
  });
  useEffect(() => {
    if (left === null) return;
    const timer = setTimeout(count, 1000);
    return () => clearTimeout(timer);
  }, [left]);

  useEffect(() => {
    if (started) return;
    const onKey = (event: KeyboardEvent) => {
      const arrow = ARROWS[event.key];
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        if (area) start();
        else if (given) setArea(given.suggested);
      } else if (arrow) {
        event.preventDefault();
        setLeft(null);
        if (!area) {
          if (given) setArea(given.suggested);
          return;
        }
        const by = { x: arrow.x * STEP, y: arrow.y * STEP };
        setArea(
          event.shiftKey
            ? resized(area, { x: 1, y: 1 }, by, screenSize())
            : moved(area, by, screenSize()),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const begin = (event: PointerEvent, what: (from: Point) => Dragging) => {
    if (started || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = what({ x: event.clientX, y: event.clientY });
    root.current?.focus();
    told.current = false;
    // A hand on it: it waits.
    setLeft(null);
  };
  const tell = () => {
    if (told.current) return;
    told.current = true;
    void api.here().catch(() => undefined);
  };
  const drag = (event: PointerEvent) => {
    const now = dragging.current;
    const to = { x: event.clientX, y: event.clientY };
    if (!now) {
      if (!area && given) setOver(windowAt(given.windows, to));
      return;
    }
    const by = { x: to.x - now.from.x, y: to.y - now.from.y };
    if (now.do === 'draw') {
      if (!drawing && isClick(now.from, to)) return;
      setDrawing({ area: between(now.from, to, screenSize()), to });
      tell();
    } else {
      setArea(
        now.do === 'move'
          ? moved(now.area, by, screenSize())
          : resized(now.area, now.grip, by, screenSize()),
      );
      tell();
    }
  };
  const end = () => {
    const now = dragging.current;
    dragging.current = null;
    setDrawing(null);
    if (now?.do !== 'draw') return;
    // A click beside an area lets go of it; the next one chooses a window.
    const next = drawing ? drawing.area : area || !given ? null : windowAt(given.windows, now.from);
    const chosen = next && isEnough(next) ? next : null;
    setArea(chosen);
    setOver(null);
    if (!chosen) return;
    setLeft(COUNT);
    tell();
  };
  const stopDragging = () => {
    dragging.current = null;
    setDrawing(null);
  };

  if (started) {
    return (
      <div
        className="record-area"
        data-started
        style={area ? placeOf(area) : undefined}
        aria-hidden="true"
      />
    );
  }
  const pill = pillAt(area, screenSize(), given?.hint ?? null);
  const at = drawing && sizeAt(drawing.to, screenSize());
  const size = area ? `${area.width} × ${area.height}` : t('findings.recording.areaNone');
  return (
    <main
      ref={root}
      tabIndex={-1}
      aria-label={t('findings.recording.area')}
      aria-describedby={keys}
      className="record-choose"
      data-empty={area || drawing ? undefined : true}
      onPointerDown={(event) => begin(event, (from) => ({ do: 'draw', from }))}
      onPointerMove={drag}
      onPointerUp={end}
      onPointerCancel={stopDragging}
      onPointerLeave={() => setOver(null)}
    >
      <p id={keys} className="sr-only">
        {t('findings.recording.areaKeys')}
      </p>
      {!area && !drawing && over && (
        <div className="record-area" data-window style={placeOf(over)} />
      )}
      {drawing && at && (
        <>
          <div className="record-area" data-drawing style={placeOf(drawing.area)} />
          <span className="record-size" style={{ left: at.x, top: at.y, ...SIZE }}>
            {drawing.area.width} × {drawing.area.height}
          </span>
        </>
      )}
      {area && !drawing && (
        <div
          className="record-area"
          data-testid="record-area"
          style={placeOf(area)}
          onPointerDown={(event) =>
            begin(event, (from) => ({ do: 'move', from, area, grip: { x: 0, y: 0 } }))
          }
        >
          {GRIPS.map((grip) => (
            <span
              key={`${grip.x} ${grip.y}`}
              className="record-grip"
              data-x={grip.x}
              data-y={grip.y}
              onPointerDown={(event) => begin(event, (from) => ({ do: 'size', from, area, grip }))}
            />
          ))}
        </div>
      )}
      <div
        className="record-pill"
        hidden={drawing !== null}
        style={{ left: pill.x, top: pill.y, width: PILL.width, height: PILL.height }}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerMove={(event) => {
          // A click here chooses no window, so none is lit under it.
          event.stopPropagation();
          setOver(null);
        }}
      >
        <span role="status" className="min-w-0 truncate font-semibold tabular-nums">
          {size}
        </span>
        <span className="text-ink-2 min-w-0 flex-1 truncate text-[12px]">
          {left !== null
            ? t('findings.recording.startsIn', { seconds: left })
            : area &&
              given &&
              t('findings.recording.limit', { seconds: Math.round(given.maxMs / 1000) })}
        </span>
        <PillButton size="sm" title="Esc" onClick={cancel}>
          {t('findings.recording.cancel')}
        </PillButton>
        {area && (
          <PillButton size="sm" tone="ember" title="↵" onClick={start}>
            {t('findings.recording.start')}
          </PillButton>
        )}
      </div>
    </main>
  );
}
