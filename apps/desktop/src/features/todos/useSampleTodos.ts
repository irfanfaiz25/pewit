import { useCallback, useState } from 'react';

/** Sample items until real todos exist (Phase 2). Shared by the notch panel and the sticky panel. */
export type SampleTodoId = 'review' | 'explain' | 'pull';

export const SAMPLE_TODO_IDS: readonly SampleTodoId[] = ['review', 'explain', 'pull'];

const INITIAL: Record<SampleTodoId, boolean> = { review: false, explain: false, pull: true };

export function useSampleTodos() {
  const [done, setDone] = useState(INITIAL);

  const toggle = useCallback(
    (id: SampleTodoId) => (next: boolean) => setDone((current) => ({ ...current, [id]: next })),
    [],
  );

  const left = SAMPLE_TODO_IDS.filter((id) => !done[id]).length;
  return { done, toggle, left };
}
