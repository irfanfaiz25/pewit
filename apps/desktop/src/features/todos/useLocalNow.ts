import { useEffect, useState } from 'react';
import { currentLocalNow, type LocalNow } from './due';

/** The user's local date and time, refreshed every minute and when the window gets focus. */
export function useLocalNow(): LocalNow {
  const [now, setNow] = useState<LocalNow>(() => currentLocalNow());

  useEffect(() => {
    const refresh = () =>
      setNow((current) => {
        const next = currentLocalNow();
        // Keep the same object while the minute has not changed, so nothing re-renders for nothing.
        return next.date === current.date && next.time === current.time ? current : next;
      });
    const timer = setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return now;
}
