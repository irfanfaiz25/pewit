import { isolateHistory } from '@codemirror/commands';
import { EditorSelection, Prec, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap, type ViewUpdate } from '@codemirror/view';
import { insideNode } from './formatting';
import {
  cellBelow,
  cellsFromHtml,
  cellsFromTsv,
  leaveTable,
  moveCell,
  tableAt,
  tableFromCells,
  tidyTable,
} from './tables';

/** Runs a table edit when the cursor is in a table; otherwise the key does what it always did. */
const inTable =
  (edit: (state: EditorState) => ReturnType<typeof moveCell>) =>
  (view: EditorView): boolean => {
    const spec = edit(view.state);
    if (!spec) return false;
    view.dispatch(view.state.update(spec, { userEvent: 'input' }));
    return true;
  };

/**
 * The keys of a table: Tab and Shift+Tab between cells, Enter to the cell below, Esc out. Above
 * the editor's own keys, so Enter moves instead of breaking the table.
 */
export const tableKeymap = Prec.high(
  keymap.of([
    { key: 'Tab', run: inTable((state) => moveCell(state, true)) },
    { key: 'Shift-Tab', run: inTable((state) => moveCell(state, false)) },
    { key: 'Enter', run: inTable(cellBelow) },
    { key: 'Escape', run: inTable(leaveTable) },
  ]),
);

/** A `|` typed in a cell is text, so it is written `\|` (a column is added with the table bar). */
const escapePipes = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '|' || !tableAt(view.state, from) || insideNode(view.state, 'InlineCode')) {
    return false;
  }
  view.dispatch({
    changes: { from, to, insert: '\\|' },
    selection: EditorSelection.cursor(from + 2),
    userEvent: 'input.type',
  });
  return true;
});

/** Lines a table up once the cursor has left it (never while typing in it). */
const tidyOnLeave = ViewPlugin.fromClass(
  class {
    update(update: ViewUpdate) {
      if (!update.selectionSet || update.view.composing) return;
      const before = update.startState.selection.main.head;
      const table = tableAt(update.startState, before);
      if (!table) return;
      const from = update.changes.mapPos(table.from, 1);
      const to = update.changes.mapPos(table.to, -1);
      const head = update.state.selection.main.head;
      if (head >= from && head <= to) return;
      const view = update.view;
      // Not inside an update: the change is made right after it.
      queueMicrotask(() => {
        const spec = tidyTable(view.state, from);
        if (spec) view.dispatch({ ...spec, userEvent: 'input.tidy' });
      });
    }
  },
);

/** Blank lines that keep a block apart from the text around the range it replaces. */
export function blockAround(state: EditorState, from: number, to: number) {
  const startLine = state.doc.lineAt(from);
  const endLine = state.doc.lineAt(to);
  const textBefore = state.sliceDoc(startLine.from, from).trim();
  const textAfter = state.sliceDoc(to, endLine.to).trim();
  const lineAbove = startLine.number > 1 ? state.doc.line(startLine.number - 1).text.trim() : '';
  const lineBelow =
    endLine.number < state.doc.lines ? state.doc.line(endLine.number + 1).text.trim() : '';
  const before = textBefore ? '\n\n' : lineAbove ? '\n' : '';
  const after = textAfter ? '\n\n' : lineBelow ? '\n' : '';
  return { before, after };
}

/**
 * A table copied from a spreadsheet or a web page becomes a Markdown table. The plain text is
 * pasted first and turned into the table as a second step, so ⌘Z gives the plain text back.
 */
const pasteTables = EditorView.domEventHandlers({
  paste(event, view) {
    const data = event.clipboardData;
    if (!data || view.state.readOnly) return false;
    const text = data.getData('text/plain');
    const cells = cellsFromHtml(data.getData('text/html')) ?? cellsFromTsv(text);
    const markdown = cells ? tableFromCells(cells) : null;
    if (!markdown || !text) return false;
    const { state } = view;
    if (
      ['Table', 'FencedCode', 'CodeBlock', 'InlineCode'].some((name) => insideNode(state, name))
    ) {
      return false;
    }
    event.preventDefault();
    const { from, to } = state.selection.main;
    view.dispatch({
      changes: { from, to, insert: text },
      selection: EditorSelection.cursor(from + text.length),
      userEvent: 'input.paste',
    });
    const pasted = view.state;
    const end = from + text.length;
    const { before, after } = blockAround(pasted, from, end);
    view.dispatch({
      changes: { from, to: end, insert: `${before}${markdown}${after}` },
      selection: EditorSelection.cursor(from + before.length + markdown.length),
      userEvent: 'input.paste.table',
      annotations: isolateHistory.of('before'),
      scrollIntoView: true,
    });
    return true;
  },
});

/** Everything that makes tables editable (15D, D-099), for `MarkdownEditor`. */
export function tableEditing(): Extension {
  return [tableKeymap, escapePipes, tidyOnLeave, pasteTables];
}
