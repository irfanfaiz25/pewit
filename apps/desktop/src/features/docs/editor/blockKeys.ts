import { isolateHistory } from '@codemirror/commands';
import {
  EditorSelection,
  EditorState,
  Prec,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import { setLineKind } from './blockKinds';
import { moveBlockBy } from './blockMove';
import {
  backspaceInCode,
  codeAt,
  codeBlockAt,
  codeBlocks,
  enterInCode,
  indentCode,
  leaveCode,
  selectCode,
} from './codeBlocks';
import { insideNode } from './formatting';
import { HEADING, ITEM, asText, changedLines, linesOf } from './lines';
import { nextMark, renumber, shiftItems } from './lists';

/**
 * The keys of Notion on plain Markdown (21C, D-180): Enter, Backspace and Tab in lists, quotes, headings and code, and ⌥⇧↑ and ⌥⇧↓
 * to move a block. A key that has nothing to do here falls through to the table keys and the editor's own.
 */

const edit = (view: EditorView, spec: TransactionSpec, event = 'input'): true => {
  view.dispatch({ scrollIntoView: true, userEvent: event, ...spec });
  return true;
};

/** The line of a plain cursor outside code. */
function plainLine(state: EditorState) {
  const { main, ranges } = state.selection;
  if (state.readOnly || !main.empty || ranges.length > 1 || codeBlockAt(state, main.head)) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  return { line, column: main.head - line.from };
}

/** Enter in an item: the next one, with a box of its own in a task list, and the numbers after it count again. */
function nextItem(state: EditorState, item: RegExpExecArray): TransactionSpec {
  const { head } = state.selection.main;
  const [, indent = '', mark = '', , box] = item;
  const line = state.doc.lineAt(head).number;
  const insert = `\n${indent}${nextMark(mark)} ${box ? '[ ] ' : ''}`;
  // The space the line is cut at does not start the new item.
  const rest = state.doc.lineAt(head).text.slice(head - state.doc.lineAt(head).from);
  const gap = rest.length - rest.trimStart().length;
  const added = state.update({
    changes: { from: head, to: head + gap, insert: asText(insert) },
    selection: { anchor: head + insert.length },
  });
  const before = linesOf(added.state);
  const after = [...before];
  renumber(after, line, line);
  const counted = added.state.changes(changedLines(before, after));
  return {
    changes: added.changes.compose(counted),
    selection: added.newSelection.map(counted, 1),
  };
}

const enter: Command = (view) => {
  const { state } = view;
  const here = plainLine(state);
  if (!here || insideNode(state, 'Table')) return false;
  const { line, column } = here;
  const item = ITEM.exec(line.text);
  if (item && column >= item[0].length) {
    if (line.text.trim() !== item[0].trim()) return edit(view, nextItem(state, item));
    // An empty item goes a step out, and ends the list when it is out.
    if (item[1]) return edit(view, shiftItems(state, false) ?? {});
    return edit(view, setLineKind(state, 'text'));
  }
  if (/^\s*>\s*$/.test(line.text)) return edit(view, setLineKind(state, 'text'));
  if (HEADING.test(line.text) && column === line.length) {
    return edit(view, state.replaceSelection(asText('\n')));
  }
  return false;
};

/** Backspace right behind the mark of a block makes it plain text. */
const backspace: Command = (view) => {
  const { state } = view;
  const here = plainLine(state);
  if (!here) return false;
  const { line, column } = here;
  const item = ITEM.exec(line.text);
  const mark = item?.[0] ?? /^(?:#{1,6} |> ?)/.exec(line.text)?.[0];
  if (!mark || column !== mark.length) return false;
  return edit(view, setLineKind(state, 'text'), 'delete');
};

/** Tab belongs to the text (Esc and then Tab leaves it): it moves items and code, and does nothing in plain text. */
const tab =
  (inward: boolean): Command =>
  (view) => {
    if (indentCode(inward)(view)) return true;
    if (view.state.readOnly || insideNode(view.state, 'Table')) return false;
    const spec = shiftItems(view.state, inward);
    return edit(view, spec ?? {});
  };

/** Esc lets the next Tab leave the editor (WCAG 2.1.2), and still does what it did. */
const leaveWithTab: Command = (view) => {
  view.setTabFocusMode(2000);
  return false;
};

/** `[]` and a space make a task, in an item too. */
const typedTask = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  if (text !== ' ' || from !== to || state.readOnly || codeAt(state, from)) return false;
  const line = state.doc.lineAt(from);
  const typed = /^(\s*)([-*+] )?\[ ?\]$/.exec(line.text.slice(0, from - line.from));
  if (!typed) return false;
  return edit(view, {
    changes: {
      from: line.from + (typed[1]?.length ?? 0),
      to: from,
      insert: `${typed[2] ?? '- '}[ ] `,
    },
    annotations: isolateHistory.of('full'),
  });
});

/** A click or an arrow never leaves the cursor before the mark of an item, where a word would break the list. */
const behindItemMark = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || !tr.selection || !tr.isUserEvent('select')) return tr;
  const { main } = tr.newSelection;
  if (!main.empty) return tr;
  const { startState: state } = tr;
  const line = state.doc.lineAt(main.head);
  const item = ITEM.exec(line.text);
  const column = main.head - line.from;
  if (!item || column >= item[0].length || codeBlockAt(state, main.head)) return tr;
  const old = state.selection.main.head;
  // Left from the first letter goes to the line above.
  const back = old === line.from + item[0].length && line.number > 1 && column > 0;
  const anchor = back ? line.from - 1 : line.from + item[0].length;
  return [tr, { selection: EditorSelection.cursor(anchor), sequential: true }];
});

const first =
  (...commands: Command[]): Command =>
  (view) =>
    commands.some((command) => command(view));

/** For `MarkdownEditor`, after the table keys. */
export const blockKeys: Extension = [
  codeBlocks,
  typedTask,
  behindItemMark,
  Prec.high(
    keymap.of([
      { key: 'Enter', run: first(enterInCode, enter) },
      { key: 'Backspace', run: first(backspaceInCode, backspace) },
      { key: 'Tab', run: tab(true), shift: tab(false) },
      { key: 'ArrowDown', run: leaveCode(true) },
      { key: 'ArrowUp', run: leaveCode(false) },
      { key: 'Mod-a', run: selectCode },
      { key: 'Alt-Shift-ArrowUp', run: moveBlockBy(true), preventDefault: true },
      { key: 'Alt-Shift-ArrowDown', run: moveBlockBy(false), preventDefault: true },
    ]),
  ),
  Prec.highest(keymap.of([{ key: 'Escape', run: leaveWithTab }])),
];
