import { useEffect, useState } from 'react';
import type { NotchSwipeApi } from '@/lib/ipc/notchSwipe';

/**
 * The setting "Swipe to open and close" (D-111): read once, then kept in step with Settings. It is
 * on until the stored value says otherwise, also when it cannot be read.
 */
export function useNotchSwipe(api: NotchSwipeApi): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    void api
      .get()
      .then((value) => {
        if (!gone && typeof value === 'boolean') setOn(value);
      })
      .catch(() => {});
    void api
      .onChanged((value) => {
        if (typeof value === 'boolean') setOn(value);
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
  return on;
}
