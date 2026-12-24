import { useEffect, useRef } from 'react';
import type { NotchApi } from '@/lib/ipc/notch';

/** How long a shorter body keeps its old pointer zone, so the shape can shrink into the new one first (D-108). */
export const SHRINK_WAIT_MS = 260;

/**
 * While the panel is open, tells the native side how high its body is, so the transparent part of the
 * window under a shorter body lets clicks through to the apps under it (D-110, D-115). A growing body is
 * reported at once, a shrinking one after the shape has shrunk into it, and `null` when the panel closes.
 */
export function useBodyZone(
  api: Pick<NotchApi, 'setBody'>,
  open: boolean,
  body: number | null,
): void {
  const sent = useRef<number | null>(null);

  useEffect(() => {
    if (!open || body === null || body <= 0 || body === sent.current) return;
    const report = () => {
      sent.current = body;
      void api.setBody(body).catch(() => {});
    };
    if (body > (sent.current ?? 0)) {
      report();
      return;
    }
    const timer = setTimeout(report, SHRINK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [api, open, body]);

  useEffect(() => {
    if (!open) return;
    return () => {
      sent.current = null;
      void api.setBody(null).catch(() => {});
    };
  }, [api, open]);
}
