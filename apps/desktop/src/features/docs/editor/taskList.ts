import type { EditorState, TransactionSpec } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';

/** `- [ ] text`, `* [x] text`, `1. [X] text`: the part before the box, then the box. */
const TASK_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/;

/**
 * The edit that ticks or unticks the task on the line at `pos`, or null when the line is not a
 * task. Only the one character inside the brackets changes; nothing else in the file does.
 */
export function toggleTaskAt(state: EditorState, pos: number): TransactionSpec | null {
  const line = state.doc.lineAt(pos);
  const match = TASK_LINE.exec(line.text);
  if (!match) return null;
  const at = line.from + (match[1]?.length ?? 0) + 1;
  const done = match[2] !== ' ';
  return { changes: { from: at, to: at + 1, insert: done ? ' ' : 'x' } };
}

/** The editor command behind Cmd+Enter: tick or untick the task on the cursor's line. */
export function toggleTask(view: EditorView): boolean {
  const spec = toggleTaskAt(view.state, view.state.selection.main.head);
  if (!spec) return false;
  view.dispatch(spec);
  return true;
}

/** The checkbox drawn in place of `[ ]` or `[x]`. Clicking it edits the text like typing would. */
export class TaskCheckbox extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly label: string,
  ) {
    super();
  }

  override eq(other: TaskCheckbox) {
    return other.checked === this.checked && other.label === this.label;
  }

  override toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-md-checkbox';
    box.checked = this.checked;
    box.setAttribute('aria-label', this.label);
    // The text area is the one tab stop; the keyboard path is Cmd+Enter on the line.
    box.tabIndex = -1;
    box.addEventListener('mousedown', (event) => {
      event.preventDefault(); // keep the focus and the cursor where they are
      const spec = toggleTaskAt(view.state, view.posAtDOM(box));
      if (spec) view.dispatch(spec);
    });
    return box;
  }

  override ignoreEvent() {
    return true;
  }
}
