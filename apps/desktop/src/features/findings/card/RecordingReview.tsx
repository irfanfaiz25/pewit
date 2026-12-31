import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { formatSize } from '@/lib/formatSize';
import { isWhole, msOf, type Side } from '../recording/cut';
import { clock, lengthOf } from '../recording/time';
import { useFilm } from './useFilm';
import type { Review } from './useReview';

/** The recording in the place of its picture. A click plays it or pauses it. */
export function RecordingVideo({ review }: { review: Review }) {
  const { t } = useTranslation();
  const { src, playing, setVideo, toggle } = review;
  if (src === null) {
    return <p className="text-ink-2 text-[13px]">{t('findings.recording.gone')}</p>;
  }
  if (!src) return null;
  return (
    <div className="recording-video">
      <video ref={setVideo} src={src} muted playsInline preload="auto" />
      <button
        type="button"
        className="recording-play"
        aria-label={t(playing ? 'findings.recording.pauseLong' : 'findings.recording.playLong')}
        onClick={toggle}
      >
        {!playing && (
          <span>
            <Icon name="play" fill="currentColor" className="ml-1 h-5 w-5" />
          </span>
        )}
      </button>
    </div>
  );
}

/** How far an arrow key moves an end. */
const STEP_MS = 500;

/** Under it: its length with an end to drag on both sides, how large it is, and that nothing in it can be covered. */
export function RecordingPanel({ review }: { review: Review }) {
  const { t } = useTranslation();
  const track = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLCanvasElement>(null);
  const dragged = useRef<Side | null>(null);
  const { src, ms, bytes, cut, at, moveEnd } = review;
  useFilm(film, src, ms);
  const part = (value: number) => `${(value / Math.max(ms, 1)) * 100}%`;

  const end = (side: Side) => {
    const value = side === 'from' ? cut.fromMs : cut.toMs;
    const onMove = (event: PointerEvent) => {
      const box = track.current?.getBoundingClientRect();
      if (dragged.current !== side || !box) return;
      moveEnd(side, ((event.clientX - box.left) / box.width) * ms);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const by = {
        ArrowLeft: -STEP_MS,
        ArrowDown: -STEP_MS,
        ArrowRight: STEP_MS,
        ArrowUp: STEP_MS,
      };
      const step = by[event.key as keyof typeof by];
      if (step === undefined) return;
      event.preventDefault();
      moveEnd(side, value + step);
    };
    return (
      <span
        role="slider"
        tabIndex={0}
        className="recording-end"
        style={side === 'from' ? { left: part(value) } : { left: `calc(${part(value)} - 14px)` }}
        aria-label={t(
          side === 'from' ? 'findings.recording.cutStart' : 'findings.recording.cutEnd',
        )}
        aria-valuemin={0}
        aria-valuemax={ms}
        aria-valuenow={value}
        aria-valuetext={t('findings.recording.seconds', { count: Math.round(value / 100) / 10 })}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.focus();
          dragged.current = side;
        }}
        onPointerMove={onMove}
        onLostPointerCapture={() => (dragged.current = null)}
        onKeyDown={onKeyDown}
      />
    );
  };

  const size = formatSize((bytes * msOf(cut)) / Math.max(ms, 1));
  return (
    <div className="recording-panel">
      <div
        ref={track}
        role="group"
        aria-label={t('findings.recording.track')}
        className="recording-track"
      >
        <canvas ref={film} aria-hidden="true" />
        <span className="recording-off" style={{ left: 0, width: part(cut.fromMs) }} />
        <span className="recording-off" style={{ left: part(cut.toMs), right: 0 }} />
        <span className="recording-head" style={{ left: part(at) }} />
        <span
          className="recording-keep"
          style={{ left: part(cut.fromMs), width: part(msOf(cut)) }}
        />
        {end('from')}
        {end('to')}
      </div>
      <p className="text-ink-2 flex h-4 shrink-0 items-center justify-between text-[12px] tabular-nums">
        <span>
          {clock(at - cut.fromMs)} / {lengthOf(msOf(cut))}
        </span>
        <span>{isWhole(cut, ms) ? size : t('findings.recording.about', { size })}</span>
      </p>
      <p className="bg-card flex min-h-0 flex-1 items-center gap-2.5 rounded-lg px-3 text-[12px] leading-4">
        <Icon name="info" className="text-clay-text h-4 w-4 shrink-0" />
        <span>{t('findings.recording.warning')}</span>
      </p>
    </div>
  );
}
