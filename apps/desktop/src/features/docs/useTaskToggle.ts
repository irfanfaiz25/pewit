import { useCallback, useRef, useState } from 'react';
import { toUiError, type DataApi, type Doc, type UiError } from '@/lib/ipc/data';
import { taskSources, toggleTaskLine } from './render/taskToggle';

export interface TaskToggle {
  /** Ticks or unticks the task of the n-th box of the page. Ignored while a save runs. */
  toggle: (index: number) => Promise<void>;
  /** Puts back the last tick made here. */
  undo: () => Promise<void>;
  canUndo: boolean;
  /** Why the last tick was not saved; the doc is read again when another app changed it. */
  error: UiError | null;
}

interface Options {
  doc: Doc | null;
  text: string | null;
  /** The doc and its text as saved, so the page shows the tick at once. */
  onSaved: (doc: Doc, text: string) => void;
  /** The file changed outside this window: read it again. */
  reload: () => void;
}

/**
 * Ticking tasks from the reading view (13F). A tick is an ordinary save of the doc: one character of the markdown
 * changes (`[ ]` to `[x]`), it is saved with the hash the file had when it was read, so an edit made elsewhere in
 * the meantime is never overwritten (the save is refused, the doc is read again and nothing is lost), and it marks
 * a shared doc "changed since shared" like any edit.
 */
export function useTaskToggle(api: Pick<DataApi, 'docsSave'>, options: Options): TaskToggle {
  const { doc, text, onSaved, reload } = options;
  const [error, setError] = useState<UiError | null>(null);
  const [undoLines, setUndoLines] = useState<number[]>([]);
  const busy = useRef(false);

  const save = useCallback(
    async (line: number): Promise<boolean> => {
      if (busy.current || doc === null || text === null) return false;
      const next = toggleTaskLine(text, line);
      if (next === null) return false;
      busy.current = true;
      try {
        const saved = await api.docsSave(doc.id, next, doc.contentHash);
        setError(null);
        onSaved(saved, next);
        return true;
      } catch (failure) {
        const problem = toUiError(failure);
        setError(problem);
        if (problem.code === 'conflict') {
          // What is on disk is newer than what was ticked: show it, and forget ticks made on the old text.
          setUndoLines([]);
          reload();
        }
        return false;
      } finally {
        busy.current = false;
      }
    },
    [api, doc, text, onSaved, reload],
  );

  const toggle = useCallback(
    async (index: number) => {
      if (text === null) return;
      const source = taskSources(text)[index];
      if (!source || source.quoted) return;
      if (await save(source.line)) setUndoLines((lines) => [...lines, source.line]);
    },
    [save, text],
  );

  const undo = useCallback(async () => {
    const line = undoLines.at(-1);
    if (line === undefined) return;
    if (await save(line)) setUndoLines((lines) => lines.slice(0, -1));
  }, [save, undoLines]);

  return { toggle, undo, canUndo: undoLines.length > 0, error };
}
