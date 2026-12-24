import { useEffect, useState } from 'react';

/** `on`, and still true for `ms` after it went off: a gap between two tracks is not the end of the music. */
export function useLinger(on: boolean, ms: number): boolean {
  const [lingering, setLingering] = useState(on);
  if (on && !lingering) setLingering(true);
  useEffect(() => {
    if (on || !lingering) return;
    const timer = setTimeout(() => setLingering(false), ms);
    return () => clearTimeout(timer);
  }, [on, lingering, ms]);
  return on || lingering;
}
