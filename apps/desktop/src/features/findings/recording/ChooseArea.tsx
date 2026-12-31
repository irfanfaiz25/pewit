import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import type { Area, ChooseAreaApi } from '@/lib/ipc/record';
import { PILL, between, moved, pillAt, resized, type Grip, type Point } from './area';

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

type Dragging =
  { do: 'draw'; from: Point } | { do: 'move' | 'size'; from: Point; area: Area; grip: Grip };

const screenSize = () => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * One display while the person chooses what to record on it (D-214), and the frame around that afterwards. The window covers
 * the whole display; once it records, it lets every click through (`native/recording.rs`).
 */
export function ChooseArea({ api }: { api: ChooseAreaApi }) {
  const { t } = useTranslation();
  const root = useRef<HTMLElement>(null);
  const keys = useId();
  const [area, setArea] = useState<Area | null>(null);
  const [hint, setHint] = useState<Area | null>(null);
  const [maxMs, setMaxMs] = useState<number | null>(null);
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
        setArea(start.area);
        setMaxMs(start.maxMs);
        setHint(start.hint);
        root.current?.focus();
      },
      () => undefined,
    );
    void api
      .onElsewhere(() => setArea(null))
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
    api.choose(area).catch(() => setStarted(false));
  };

  useEffect(() => {
    if (started) return;
    const onKey = (event: KeyboardEvent) => {
      const arrow = ARROWS[event.key];
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        start();
      } else if (arrow && area) {
        event.preventDefault();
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
  };
  const dragged = (next: Area) => {
    setArea(next);
    if (told.current) return;
    told.current = true;
    void api.here().catch(() => undefined);
  };
  const drag = (event: PointerEvent) => {
    const now = dragging.current;
    if (!now) return;
    const to = { x: event.clientX, y: event.clientY };
    const by = { x: to.x - now.from.x, y: to.y - now.from.y };
    if (now.do === 'draw') {
      // A click, or a slip of the hand, leaves what was chosen.
      const drawn = between(now.from, to, screenSize());
      if (drawn) dragged(drawn);
    } else {
      dragged(
        now.do === 'move'
          ? moved(now.area, by, screenSize())
          : resized(now.area, now.grip, by, screenSize()),
      );
    }
  };
  const end = () => {
    dragging.current = null;
  };

  const place = area && {
    left: area.x,
    top: area.y,
    width: area.width,
    height: area.height,
  };
  if (started) {
    return (
      <div className="record-area" data-started style={place ?? undefined} aria-hidden="true" />
    );
  }
  const pill = pillAt(area, screenSize(), hint);
  const size = area ? `${area.width} × ${area.height}` : t('findings.recording.areaNone');
  return (
    <main
      ref={root}
      tabIndex={-1}
      aria-label={t('findings.recording.area')}
      aria-describedby={keys}
      className="record-choose"
      data-empty={area ? undefined : true}
      onPointerDown={(event) => begin(event, (from) => ({ do: 'draw', from }))}
      onPointerMove={drag}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <p id={keys} className="sr-only">
        {t('findings.recording.areaKeys')}
      </p>
      {area && (
        <div
          className="record-area"
          data-testid="record-area"
          style={place ?? undefined}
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
        style={{ left: pill.x, top: pill.y, width: PILL.width, height: PILL.height }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <span role="status" className="min-w-0 truncate font-semibold tabular-nums">
          {size}
        </span>
        <span className="text-ink-2 min-w-0 flex-1 truncate text-[12px]">
          {area &&
            maxMs !== null &&
            t('findings.recording.limit', { seconds: Math.round(maxMs / 1000) })}
        </span>
        <PillButton size="sm" title="Esc" onClick={cancel}>
          {t('findings.recording.cancel')}
        </PillButton>
        <PillButton size="sm" tone="ember" title="↵" disabled={!area} onClick={start}>
          {t('findings.recording.start')}
        </PillButton>
      </div>
    </main>
  );
}
