import { useCallback, useState, type RefObject } from 'react';
import type { Mark, MarkKind } from '@/lib/ipc/findings';
import { MAX_MARKS, countedAgain, middleMark, numberMark, written, type Writing } from './marks';

interface MarkingInput {
  /** The picture that is drawn on. On another one nothing is chosen or being written. */
  on: string | undefined;
  marks: Mark[];
  setMarks: (marks: Mark[]) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** The tool it begins with; `null` for none, where that is a choice. */
  first: MarkKind | null;
  /** What holds the drawing, to find a mark in. */
  root: RefObject<HTMLElement | null>;
  /** Puts the focus where it belongs when no mark has it. */
  onRest: () => void;
}

export type Marking = ReturnType<typeof useMarking>;

/** Drawing on a picture with tools (D-156), on the card and in the viewer (D-206): the tool, the chosen mark and the text that is being written. */
export function useMarking({
  on,
  marks,
  setMarks,
  undo,
  redo,
  canUndo,
  canRedo,
  first,
  root,
  onRest,
}: MarkingInput) {
  const [tool, setTool] = useState(first);
  /** The mark that is chosen, and on which picture. */
  const [choice, setChoice] = useState<{ on: string; mark: number } | null>(null);
  const selected = choice && choice.on === on ? choice.mark : null;
  const select = useCallback(
    (mark: number | null) => setChoice(mark === null || !on ? null : { on, mark }),
    [on],
  );
  const [draft, setDraft] = useState<(Writing & { on: string }) | null>(null);
  const writing = draft && draft.on === on ? draft : null;
  const write = (next: Writing | null) => setDraft(next && on ? { ...next, on } : null);

  const focusMark = (index: number) =>
    requestAnimationFrame(() =>
      root.current?.querySelector<SVGGElement>(`.mark[data-index="${index}"]`)?.focus(),
    );
  /** The end of writing a text: with Enter the keys go on at the mark, or elsewhere when there is none. */
  const finish = (done: Writing, how: 'enter' | 'left') => {
    const next = written(marks, done);
    write(null);
    if (next !== marks) setMarks(next);
    const index = done.index ?? next.length - 1;
    const there =
      next.length > marks.length || (done.index !== null && next.length === marks.length);
    select(there ? index : null);
    if (how !== 'enter') return;
    if (there) focusMark(index);
    else onRest();
  };
  /** Without a drag, as from the keyboard, a tool puts its mark in the middle to move from there. */
  const addInMiddle = (kind: MarkKind) => {
    if (marks.length >= MAX_MARKS) return;
    const middle = { x: 0.5, y: 0.5 };
    if (kind === 'text') {
      write({ index: null, at: middle, text: '' });
      return;
    }
    setMarks([...marks, kind === 'number' ? numberMark(marks, middle) : middleMark(kind)]);
    select(marks.length);
    focusMark(marks.length);
  };
  const counted = countedAgain(marks);

  return {
    tool,
    /** Takes a tool. With the keyboard it also puts its mark on the picture. */
    take: (kind: MarkKind | null, byKeyboard: boolean) => {
      setTool(kind);
      if (kind === null) select(null);
      else if (byKeyboard) addInMiddle(kind);
    },
    selected,
    undo: useCallback(() => {
      select(null);
      undo();
    }, [select, undo]),
    redo: useCallback(() => {
      select(null);
      redo();
    }, [select, redo]),
    canUndo,
    canRedo,
    /** Counts the numbers from 1 again; `null` when they are right. */
    countAgain: counted === marks ? null : () => setMarks(counted),
    /** Takes away the chosen mark; `null` when none is. */
    removeChosen:
      selected === null
        ? null
        : () => {
            setMarks(marks.filter((_, index) => index !== selected));
            select(null);
          },
    /** What `MarkCanvas` needs of it. */
    canvas: {
      marks,
      tool,
      selected,
      onSelect: select,
      onChange: setMarks,
      writing,
      onWriting: write,
      onWritten: finish,
      onRemoved: onRest,
    },
  };
}
