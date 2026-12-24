import { useCallback, useEffect, useState } from 'react';
import type { ClaudeLinkView, UsageApi } from '@/lib/ipc/usage';

export interface ClaudeLink {
  /** Null until read. */
  view: ClaudeLinkView | null;
  busy: boolean;
  failed: boolean;
  /** Turning it off did not remove the line (the person edited it): they are told to remove it by hand. */
  stuck: boolean;
  set: (enabled: boolean) => Promise<void>;
}

/**
 * "Exact limits from Claude Code" (D-120): where it stands, and turning it on or off. It is read again when `reader`
 * (whether Agent usage is on) changes, because turning that off takes the link away too.
 */
export function useClaudeLink(
  api: UsageApi,
  active: boolean,
  reader: boolean | null = null,
): ClaudeLink {
  const [view, setView] = useState<ClaudeLinkView | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (!active) return;
    let gone = false;
    api
      .claudeLinkGet()
      .then((next) => {
        if (!gone) {
          setView(next);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [api, active, reader]);

  const set = useCallback(
    async (enabled: boolean) => {
      setBusy(true);
      setStuck(false);
      try {
        const next = await api.claudeLinkSet(enabled);
        setView(next);
        setFailed(false);
        setStuck(!enabled && (next.state === 'on' || next.state === 'stale'));
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  return { view, busy, failed, stuck, set };
}
