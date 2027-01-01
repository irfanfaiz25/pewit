import { useCallback, useMemo, useRef, useState } from 'react';
import type { ZoomApi, ZoomShown, ZoomStep } from '@/lib/ipc/zoom';
import { stepped, type History } from '../card/marks';

/**
 * The marks of the picture on show in the viewer (D-206). They belong to the card it was opened from: every step goes there
 * at once and is done here too, so nothing is lost however the viewer closes. `size` is `null` for a picture that is only
 * looked at.
 */
export function useDrawing(api: ZoomApi, shown: ZoomShown | null, at: number) {
  const drawing = shown?.pictures[at]?.drawing ?? null;
  const [changes, setChanges] = useState<Partial<Record<number, History>>>({});
  const [failed, setFailed] = useState(false);
  /** One step after the other, in the order they were made. */
  const queue = useRef<Promise<void> | null>(null);
  const history = useMemo<History>(
    () => changes[at] ?? drawing ?? { past: [], now: [], next: [] },
    [changes, drawing, at],
  );

  const step = useCallback(
    (one: ZoomStep) => {
      setChanges((all) => ({ ...all, [at]: stepped(all[at] ?? drawing ?? history, one) }));
      queue.current = (queue.current ?? Promise.resolve())
        .then(() => api.draw(at, one))
        .catch(() => setFailed(true));
    },
    [api, at, drawing, history],
  );

  return {
    size: drawing,
    failed,
    /** Runs this when the card has every step: at once when there was none. */
    after: useCallback((run: () => void) => {
      if (queue.current) void queue.current.then(run);
      else run();
    }, []),
    marks: history.now,
    setMarks: useCallback((marks: History['now']) => step({ kind: 'marks', marks }), [step]),
    undo: useCallback(() => step({ kind: 'undo' }), [step]),
    redo: useCallback(() => step({ kind: 'redo' }), [step]),
    canUndo: history.past.length > 0,
    canRedo: history.next.length > 0,
  };
}
