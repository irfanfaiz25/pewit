import { useEffect, useRef, useState } from 'react';
import type { MusicAction, Track } from '@/lib/ipc/music';
import { positionAt, progressOf } from './progress';

export interface Playhead {
  positionMs: number;
  /** 0 to 1, or null when the length is not known. */
  progress: number | null;
  /** Shows the playhead at a place without moving the track (while the person drags). */
  preview: (ms: number) => void;
  /** Moves the track there. */
  seek: (ms: number) => void;
}

/** The moving position, read again every `everyMs` while `active` and playing; nothing ticks otherwise. */
export function usePlayhead(
  track: Track,
  act: (action: MusicAction) => Promise<boolean>,
  { active, everyMs }: { active: boolean; everyMs: number },
): Playhead {
  const [now, setNow] = useState(() => Date.now());
  const [wanted, setWanted] = useState<{ id: string; ms: number } | null>(null);
  const latest = useRef(0);
  const ticking = active && track.playing;
  useEffect(() => {
    if (!active) return;
    // At once, so a panel that just opened never shows the place it closed at.
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = ticking ? setInterval(() => setNow(Date.now()), everyMs) : undefined;
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, ticking, everyMs, track]);

  const positionMs = wanted?.id === track.id ? wanted.ms : positionAt(track, now);
  return {
    positionMs,
    progress: progressOf(track, positionMs),
    preview: (ms) => setWanted({ id: track.id, ms }),
    seek: (ms) => {
      const ticket = ++latest.current;
      setWanted({ id: track.id, ms });
      void act({ do: 'seek', ms: Math.round(ms) }).then(() => {
        // A newer seek is still on its way: it says when it is done.
        if (ticket === latest.current) {
          setNow(Date.now());
          setWanted(null);
        }
      });
    },
  };
}
