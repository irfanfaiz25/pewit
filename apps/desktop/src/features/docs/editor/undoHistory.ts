import { history } from '@codemirror/commands';
import { Compartment } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

const slot = new Compartment();

/** Undo and redo of the editor. */
export const undoHistory = () => slot.of(history());

/** Forgets every step so far: none of them may bring back what was just made secret (D-200). */
export function forgetHistory(view: EditorView): void {
  view.dispatch({ effects: slot.reconfigure([]) });
  view.dispatch({ effects: slot.reconfigure(history()) });
}
