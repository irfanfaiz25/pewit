import { useCallback, useEffect, useState } from 'react';
import type { Cut, Recording } from '@/lib/ipc/findings';
import { movedEnd, wholeOf, type Side } from '../recording/cut';

export interface Review {
  /** The recording as an address the page can play: `undefined` while it is read, `null` when it is gone. */
  src: string | null | undefined;
  /** For the element that plays it. */
  setVideo: (video: HTMLVideoElement | null) => void;
  ms: number;
  bytes: number;
  cut: Cut;
  playing: boolean;
  /** Where it is, in milliseconds. */
  at: number;
  toggle: () => void;
  /** Moves an end of what stays, and shows the picture there. */
  moveEnd: (side: Side, to: number) => void;
}

const seek = (video: HTMLVideoElement, ms: number) => {
  video.currentTime = ms / 1000;
};

/** A file as an address, let go when another takes its place. */
function useAddress(
  load: (version: string) => Promise<Blob>,
  version: string | null,
): string | null | undefined {
  const [held, setHeld] = useState<{ version: string; src: string | null } | null>(null);
  useEffect(() => {
    if (version === null) return;
    let left = false;
    let made: string | null = null;
    load(version).then(
      (file) => {
        if (left) return;
        made = URL.createObjectURL(file);
        setHeld({ version, src: made });
      },
      () => !left && setHeld({ version, src: null }),
    );
    return () => {
      left = true;
      if (made !== null) URL.revokeObjectURL(made);
      setHeld(null);
    };
  }, [load, version]);
  return held && held.version === version ? held.src : undefined;
}

/** Looking at a recording on its card before it is saved (D-214): play it, and cut its ends. `null` rests. */
export function useReview(
  recording: Recording | null,
  cut: Cut | null,
  onCut: (cut: Cut) => void,
  load: (version: string) => Promise<Blob>,
): Review {
  const src = useAddress(load, recording?.version ?? null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const ms = recording?.ms ?? 0;
  const kept = cut ?? wholeOf(ms);
  const { fromMs, toMs } = kept;

  // A frame at a time while it plays, so it ends where it is cut.
  useEffect(() => {
    if (!video) return;
    let frame = 0;
    const seen = () => {
      const now = video.currentTime * 1000;
      if (now >= toMs || video.ended) {
        video.pause();
        seek(video, fromMs);
        setAt(fromMs);
        return;
      }
      setAt(now);
      frame = requestAnimationFrame(seen);
    };
    const onPlay = () => {
      setPlaying(true);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(seen);
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(frame);
    };
    const onEnded = () => {
      seek(video, fromMs);
      setAt(fromMs);
    };
    if (!video.paused) onPlay();
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded);
    return () => {
      cancelAnimationFrame(frame);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
    };
  }, [video, fromMs, toMs]);

  const toggle = useCallback(() => {
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    const now = video.currentTime * 1000;
    // From the start again after the picture of an end was looked at.
    if (now < fromMs || now >= toMs - 50) seek(video, fromMs);
    video.play().catch(() => undefined);
  }, [video, fromMs, toMs]);

  const moveEnd = useCallback(
    (side: Side, to: number) => {
      const next = movedEnd({ fromMs, toMs }, ms, side, to);
      onCut(next);
      const here = side === 'from' ? next.fromMs : next.toMs;
      setAt(here);
      if (!video) return;
      video.pause();
      seek(video, here);
    },
    [video, fromMs, toMs, ms, onCut],
  );

  return {
    src,
    setVideo,
    ms,
    bytes: recording?.bytes ?? 0,
    cut: kept,
    playing,
    at: Math.max(fromMs, Math.min(at, toMs)),
    toggle,
    moveEnd,
  };
}
