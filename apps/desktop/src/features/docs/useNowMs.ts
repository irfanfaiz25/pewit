import { useEffect, useState } from 'react';

/** The current time in milliseconds, refreshed every minute, for phrases like "5 minutes ago". */
export function useNowMs(refreshMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), refreshMs);
    return () => clearInterval(timer);
  }, [refreshMs]);
  return now;
}
