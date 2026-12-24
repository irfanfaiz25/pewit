import { useCallback, useEffect, useRef, useState } from 'react';
import type { MusicAction, MusicApi, MusicPrefs, MusicState, Track } from '@/lib/ipc/music';
import { positionAt } from './progress';

/** A button is shown as done at once; this is when the player's own word is asked for again. */
export const RECHECK_MS = 1500;

export interface Music {
  /** Null until known. */
  state: MusicState | null;
  /** What plays; null while the module is off, unavailable, or nothing plays. */
  track: Track | null;
  /** The artwork as a `data:` address. */
  art: string | null;
  /** Resolves when the player answered; false when it did not take it. */
  act: (action: MusicAction) => Promise<boolean>;
  setPrefs: (prefs: MusicPrefs) => Promise<void>;
  /** Saving the preferences failed. */
  failed: boolean;
}

const pressed = (track: Track): Track => {
  const now = Date.now();
  return { ...track, playing: !track.playing, positionMs: positionAt(track, now), atMs: now };
};

/** The music module as a page needs it (D-143). `withArt` also fetches the artwork. */
export function useMusic(api: MusicApi, { withArt }: { withArt: boolean }): Music {
  const [state, setState] = useState<MusicState | null>(null);
  const [failed, setFailed] = useState(false);
  const recheck = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gone = useRef(false);

  const read = useCallback(() => {
    void api
      .get()
      .then((next) => !gone.current && setState(next))
      .catch(() => {});
  }, [api]);

  useEffect(() => {
    let off: (() => void) | undefined;
    let ended = false;
    gone.current = false;
    void api
      .onChanged((next) => !ended && setState(next))
      .then((stop) => {
        if (ended) stop();
        else off = stop;
        read();
      })
      .catch(read);
    return () => {
      ended = true;
      gone.current = true;
      off?.();
      clearTimeout(recheck.current);
    };
  }, [api, read]);

  const act = useCallback(
    async (action: MusicAction) => {
      if (action.do === 'play_pause') {
        setState((now) => (now?.track ? { ...now, track: pressed(now.track) } : now));
      }
      const taken = await api.act(action).catch(() => false);
      clearTimeout(recheck.current);
      if (!taken) read();
      else if (!gone.current) recheck.current = setTimeout(read, RECHECK_MS);
      return taken;
    },
    [api, read],
  );

  const setPrefs = useCallback(
    async (prefs: MusicPrefs) => {
      try {
        const next = await api.set(prefs);
        setState(next);
        setFailed(false);
      } catch {
        setFailed(true);
        read();
      }
    },
    [api, read],
  );

  const track = state?.prefs.enabled ? state.track : null;
  const artId = withArt ? (track?.artId ?? null) : null;
  const [loaded, setLoaded] = useState<{ track: string; id: string; url: string } | null>(null);
  const trackId = track?.id ?? '';
  useEffect(() => {
    if (!artId) return;
    let stale = false;
    void api
      .art(artId)
      .then((url) => {
        if (!stale && url) setLoaded({ track: trackId, id: artId, url });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [api, artId, trackId]);
  // While a better picture of the same track loads, the one on show stays.
  const art = artId && loaded?.track === trackId ? loaded.url : null;

  return { state, track, art, act, setPrefs, failed };
}
