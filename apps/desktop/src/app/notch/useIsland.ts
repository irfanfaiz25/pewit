import { useCallback, useEffect, useRef, useState } from 'react';
import type { IslandApi, IslandKind, IslandMessage } from '@/lib/ipc/island';
import type { NotchApi } from '@/lib/ipc/notch';

/** After the pointer leaves the island, it stays this much longer. */
export const HOVER_GRACE_MS = 1500;

/** Kinds the open panel shows by itself (the reminders bar, the check-in and update banners, the Music tab). */
const SHOWN_BY_PANEL: ReadonlySet<IslandKind> = new Set(['reminder', 'checkin', 'update', 'track']);

interface IslandOptions {
  api: IslandApi;
  onPointer: NotchApi['onPointer'];
  /** The panel is open: the island waits (or is not needed). */
  panelOpen: boolean;
  /** Grow the island out of the notch, and take it back in. */
  show: (kind: IslandKind) => void;
  hide: () => void;
  /** A message that waited for the panel to close, as it is true by then; null when it says nothing true any more. */
  renew?: (message: IslandMessage) => IslandMessage | null;
}

export interface Island {
  /** The message on show, or none. */
  message: IslandMessage | null;
  /**
   * Ends the message: Rust may send the next one. `keepShape` leaves the notch as it is, for a
   * click that opens the panel from the island.
   */
  done: (options?: { keepShape?: boolean }) => void;
}

/**
 * The island in the notch page (D-073). Rust queues the messages and sends one at a time; this
 * shows it for its own time, keeps it while the pointer is on it, and says when it is done. While
 * the panel is open nothing grows: a reminder or check-in is already in the panel, anything else
 * waits until it closes.
 */
export function useIsland({
  api,
  onPointer,
  panelOpen,
  show,
  hide,
  renew = (message) => message,
}: IslandOptions): Island {
  const [message, setMessage] = useState<IslandMessage | null>(null);
  const current = useRef<IslandMessage | null>(null);
  const held = useRef<IslandMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const panelOpenRef = useRef(panelOpen);
  const showRef = useRef(show);
  const hideRef = useRef(hide);
  const renewRef = useRef(renew);
  useEffect(() => {
    showRef.current = show;
    hideRef.current = hide;
    renewRef.current = renew;
  }, [show, hide, renew]);

  const clearTimer = () => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  };

  const done = useCallback(
    (options?: { keepShape?: boolean }) => {
      clearTimer();
      const ending = current.current;
      if (!ending) return;
      current.current = null;
      setMessage(null);
      void api
        .finished(ending.id)
        .catch(() => {})
        .finally(() => {
          // The next message usually arrives with the answer; shrink only when none did.
          if (!options?.keepShape && current.current === null) hideRef.current();
        });
    },
    [api],
  );
  const doneRef = useRef(done);
  useEffect(() => {
    doneRef.current = done;
  }, [done]);

  const startTimer = useCallback((ms: number) => {
    clearTimer();
    timer.current = setTimeout(() => doneRef.current(), ms);
  }, []);

  const receive = useCallback(
    (next: IslandMessage) => {
      if (current.current?.id === next.id) return;
      if (panelOpenRef.current) {
        if (SHOWN_BY_PANEL.has(next.kind)) void api.finished(next.id).catch(() => {});
        else held.current = next;
        return;
      }
      current.current = next;
      setMessage(next);
      showRef.current(next.kind);
      startTimer(next.stayMs);
    },
    [api, startTimer],
  );

  // The panel closed: a message that waited shows now.
  useEffect(() => {
    panelOpenRef.current = panelOpen;
    if (!panelOpen && held.current) {
      const waiting = held.current;
      held.current = null;
      const fresh = renewRef.current(waiting);
      if (fresh) receive(fresh);
      else void api.finished(waiting.id).catch(() => {});
    }
  }, [api, panelOpen, receive]);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    void api
      .onShow(receive)
      .then((unlisten) => {
        if (active) stop = unlisten;
        else unlisten();
        // Listening now: ask for a message that was sent before (at start, a late reminder).
        return api.ready();
      })
      .then((waiting) => {
        if (active && waiting) receive(waiting);
      })
      .catch(() => {});
    return () => {
      active = false;
      stop?.();
    };
  }, [api, receive]);

  // The pointer on the island keeps it; leaving gives it a little more time.
  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    void onPointer((inside) => {
      if (!current.current) return;
      if (inside) clearTimer();
      else startTimer(HOVER_GRACE_MS);
    }).then((unlisten) => {
      if (active) stop = unlisten;
      else unlisten();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [onPointer, startTimer]);

  useEffect(() => clearTimer, []);

  return { message, done };
}
