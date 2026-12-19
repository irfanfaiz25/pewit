import { useEffect, useState } from 'react';
import { HOVER_DEFAULT, type NotchHover, type NotchHoverApi } from '@/lib/ipc/notchHover';

/** Whether a value from the bridge is a pair of waits; anything else keeps what the page had. */
function isHover(value: unknown): value is NotchHover {
  const hover = value as Partial<NotchHover> | null;
  return (
    typeof hover?.openMs === 'number' &&
    typeof hover.closeMs === 'number' &&
    Number.isFinite(hover.openMs) &&
    Number.isFinite(hover.closeMs)
  );
}

/**
 * The person's hover waits (D-109): read once, then kept in step with Settings. Until they arrive,
 * and if they cannot be read, the defaults apply, so the notch always answers the pointer.
 */
export function useNotchHover(api: NotchHoverApi): NotchHover {
  const [hover, setHover] = useState<NotchHover>(HOVER_DEFAULT);
  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    void api
      .get()
      .then((value) => {
        if (!gone && isHover(value)) setHover(value);
      })
      .catch(() => {});
    void api
      .onChanged((value) => {
        if (isHover(value)) setHover(value);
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
  return hover;
}
