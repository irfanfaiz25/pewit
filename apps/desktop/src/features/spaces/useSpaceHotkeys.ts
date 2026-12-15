import { useEffect } from 'react';
import type { Space } from '@/lib/ipc/data';

/** Cmd+1 to Cmd+9 switch to the first nine Spaces. */
export function useSpaceHotkeys(spaces: Space[], select: (id: string) => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
      if (!/^[1-9]$/.test(event.key)) return;
      const space = spaces[Number(event.key) - 1];
      if (!space) return;
      event.preventDefault();
      select(space.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [spaces, select]);
}
