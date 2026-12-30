import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { fitTitle, glideMs, measureIn, titleParts, type TitleFit } from './title';

/**
 * One line that is never cut for good (KI-065). When it is longer than its place it shows "…", and glides to its end and
 * back once: when `fresh` (the song has just started), and when the pointer is on it. Not while it may not move (`still`).
 */
export function GlideLine({
  text,
  still,
  fresh = false,
  className = '',
  longestMs,
}: {
  text: string;
  still: boolean;
  fresh?: boolean;
  className?: string;
  /** The glide goes faster when it would take longer than this. */
  longestMs?: number;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [glide, setGlide] = useState<number | null>(null);
  const start = useCallback(() => {
    const line = box.current;
    const over = line ? line.scrollWidth - line.clientWidth : 0;
    if (!line || over <= 1) return;
    // Arabic and Hebrew run the other way.
    setGlide(getComputedStyle(line).direction === 'rtl' ? over : -over);
  }, []);
  // Only the start of a song counts, not that `fresh` ends a few seconds later.
  const starts = useRef(fresh);
  useEffect(() => {
    if (still || !starts.current) return;
    const frame = requestAnimationFrame(() => {
      starts.current = false;
      start();
    });
    return () => cancelAnimationFrame(frame);
  }, [still, start]);
  const moving = glide !== null && !still;
  return (
    <span
      ref={box}
      dir="auto"
      className={`glide-line ${className}`}
      data-gliding={moving ? 'true' : undefined}
      style={
        moving
          ? ({
              '--glide': `${glide}px`,
              '--glide-ms': `${glideMs(Math.abs(glide), longestMs)}ms`,
            } as CSSProperties)
          : undefined
      }
      onPointerEnter={() => {
        if (!still && glide === null) start();
      }}
      onAnimationEnd={() => setGlide(null)}
    >
      <span>{text}</span>
    </span>
  );
}

interface SongTitleProps {
  title: string;
  /** From large to small, in px. */
  sizes: readonly [number, ...number[]];
  maxLines: 1 | 2;
  still: boolean;
  fresh: boolean;
  longestMs?: number;
}

/** The title of a song in the lettering all looks share, set as large as its place allows (`fitTitle`). */
export function SongTitle({ title, sizes, maxLines, still, fresh, longestMs }: SongTitleProps) {
  const box = useRef<HTMLParagraphElement>(null);
  const [fit, setFit] = useState<TitleFit>({ size: sizes[0], lines: 1, split: false });
  // The looks write their sizes in place, so the list is a new one each time.
  const steps = sizes.join(' ');
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    let room = -1;
    const measure = () => {
      if (node.clientWidth === room) return;
      room = node.clientWidth;
      const ruler = measureIn(node);
      const [large = 16, ...smaller] = steps.split(' ').map(Number);
      setFit(fitTitle(title, [large, ...smaller], maxLines, ruler.fits));
      ruler.done();
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [title, steps, maxLines]);

  const { main, ending } = titleParts(title);
  return (
    <p
      ref={box}
      className="music-title"
      style={{ fontSize: fit.size }}
      title={title}
      data-testid="music-title"
    >
      {fit.split ? (
        <>
          <span className="sr-only">{title}</span>
          <span aria-hidden="true">
            <GlideLine text={main} still={still} fresh={fresh} longestMs={longestMs} />
            <GlideLine
              text={ending}
              still={still}
              fresh={fresh}
              longestMs={longestMs}
              className="music-title-ending"
            />
          </span>
        </>
      ) : fit.lines === 2 ? (
        <span dir="auto" className="music-title-wrap">
          {title}
        </span>
      ) : (
        <GlideLine text={title} still={still} fresh={fresh} longestMs={longestMs} />
      )}
    </p>
  );
}
