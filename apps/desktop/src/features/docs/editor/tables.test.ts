import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './markdownSupport';
import {
  addColumn,
  addRow,
  alignColumn,
  cellAt,
  cellBelow,
  deleteColumn,
  deleteRow,
  deleteTable,
  formatTable,
  leaveTable,
  moveCell,
  rawCells,
  tableAt,
  tableFromCells,
  tidyTable,
} from './tables';

/** A parsed state with the cursor where `^` is. */
function at(text: string) {
  const cursor = text.indexOf('^');
  const state = EditorState.create({
    doc: text.replace('^', ''),
    selection: EditorSelection.cursor(cursor),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

/** The text after a change with the cursor as `^` (or the selection in `[` `]`). */
function after(state: EditorState, spec: TransactionSpec | null): string {
  if (!spec) throw new Error('no change');
  const next = state.update(spec).state;
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return from === to
    ? `${doc.slice(0, from)}^${doc.slice(from)}`
    : `${doc.slice(0, from)}[${doc.slice(from, to)}]${doc.slice(to)}`;
}

const SMALL = '| a | b |\n|---|---|\n| 1 | 2 |';

describe('reading a table', () => {
  it('keeps escaped pipes and code in a cell as typed', () => {
    expect(rawCells('| a \\| b | `c` |')).toEqual(['a \\| b', '`c`']);
    expect(rawCells('a | b')).toEqual(['a', 'b']);
  });

  it('finds the table and the cell the cursor is in', () => {
    const state = at('| a | b |\n|---|---|\n| 1 | ^2 |');
    const table = tableAt(state);
    expect(table?.rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(table && cellAt(state, table)).toEqual({ row: 1, col: 1 });
    expect(tableAt(at('plain ^text'))).toBeNull();
  });

  it('never drops a cell: a long row widens the table', () => {
    const table = tableAt(at('| a |\n|---|\n| 1 | 2^ |'));
    expect(table?.rows).toEqual([
      ['a', ''],
      ['1', '2'],
    ]);
  });
});

describe('writing a table', () => {
  it('pads the columns so the pipes line up, keeping alignment', () => {
    const table = tableAt(at('| name | n |\n|:---|---:|\n| ^apple | 10 |'));
    expect(table && formatTable(table)).toBe(
      '| name  |    n |\n| :---- | ---: |\n| apple |   10 |',
    );
  });

  it('tidies a table only when it is not lined up yet', () => {
    const messy = at(`x\n\n${SMALL}^`);
    expect(tidyTable(messy, messy.doc.length)).not.toBeNull();
    const done = messy.update(tidyTable(messy, messy.doc.length) ?? {}).state;
    ensureSyntaxTree(done, done.doc.length, 5000);
    expect(tidyTable(done, done.doc.length)).toBeNull();
  });
});

describe('moving between cells', () => {
  it('Tab selects the next cell and wraps to the next row', () => {
    expect(
      after(
        at('| a^ | b |\n|---|---|\n| 1 | 2 |'),
        moveCell(at('| a^ | b |\n|---|---|\n| 1 | 2 |'), true),
      ),
    ).toBe('| a   | [b]   |\n| --- | --- |\n| 1   | 2   |');
    const end = at('| a | b^ |\n|---|---|\n| 1 | 2 |');
    expect(after(end, moveCell(end, true))).toBe('| a   | b   |\n| --- | --- |\n| [1]   | 2   |');
  });

  it('Tab in the last cell adds a row; Shift+Tab goes back', () => {
    const last = at('| a | b |\n|---|---|\n| 1 | 2^ |');
    expect(after(last, moveCell(last, true))).toBe(
      '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ^    |     |',
    );
    const back = at('| a | b |\n|---|---|\n| ^1 | 2 |');
    expect(after(back, moveCell(back, false))).toBe(
      '| a   | [b]   |\n| --- | --- |\n| 1   | 2   |',
    );
  });

  it('Enter goes to the cell below, adding a row under the last', () => {
    const top = at('| a^ | b |\n|---|---|\n| 1 | 2 |');
    expect(after(top, cellBelow(top))).toBe('| a   | b   |\n| --- | --- |\n| 1^   | 2   |');
    const bottom = at('| a | b |\n|---|---|\n| 1 | 2^ |');
    expect(after(bottom, cellBelow(bottom))).toBe(
      '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     | ^    |',
    );
  });
});

describe('changing rows and columns', () => {
  it('adds a row above or below, never above the header', () => {
    const body = at('| a | b |\n|---|---|\n| 1^ | 2 |');
    expect(tableAt(body.update(addRow(body, false) ?? {}).state)?.rows).toEqual([
      ['a', 'b'],
      ['', ''],
      ['1', '2'],
    ]);
    expect(after(body, addRow(body, true))).toBe(
      '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ^    |     |',
    );
    const head = at('| a^ | b |\n|---|---|\n| 1 | 2 |');
    expect(after(head, addRow(head, false))).toBe(
      '| a   | b   |\n| --- | --- |\n| ^    |     |\n| 1   | 2   |',
    );
  });

  it('adds and deletes columns', () => {
    const state = at('| a^ | b |\n|---|---|\n| 1 | 2 |');
    expect(after(state, addColumn(state, true))).toBe(
      '| a   | ^    | b   |\n| --- | --- | --- |\n| 1   |     | 2   |',
    );
    expect(after(state, deleteColumn(state))).toBe('| b^   |\n| --- |\n| 2   |');
    const single = at('| a^ |\n|---|\n| 1 |\n\nafter');
    expect(after(single, deleteColumn(single))).toBe('^\nafter');
  });

  it('deletes a body row, and clears the header instead of deleting it', () => {
    const body = at('| a | b |\n|---|---|\n| 1^ | 2 |\n| 3 | 4 |');
    expect(tableAt(body.update(deleteRow(body) ?? {}).state)?.rows).toEqual([
      ['a', 'b'],
      ['3', '4'],
    ]);
    const head = at('| a^ | b |\n|---|---|\n| 1 | 2 |');
    expect(tableAt(head.update(deleteRow(head) ?? {}).state)?.rows[0]).toEqual(['', '']);
  });

  it('aligns a column', () => {
    const state = at('| a | b^ |\n|---|---|\n| 1 | 2 |');
    expect(state.update(alignColumn(state, 'right') ?? {}).state.doc.toString()).toBe(
      '| a   |    b |\n| --- | ---: |\n| 1   |    2 |',
    );
  });

  it('deletes the whole table and leaves the table with Esc', () => {
    const state = at('before\n\n| a^ | b |\n|---|---|\n| 1 | 2 |\n\nafter');
    expect(state.update(deleteTable(state) ?? {}).state.doc.toString()).toBe('before\n\n\nafter');
    expect(after(state, leaveTable(state))).toContain('|\n^\nafter');
    const last = at('| a^ | b |\n|---|---|\n| 1 | 2 |');
    expect(after(last, leaveTable(last)).endsWith('| 1 | 2 |\n\n^')).toBe(true);
  });
});

describe('pasting cells', () => {
  it('makes a table from rows of cells, escaping pipes and joining lines', () => {
    expect(
      tableFromCells([
        ['Name', 'Qty'],
        ['a|b', 'two\nlines'],
      ]),
    ).toBe('| Name | Qty       |\n| ---- | --------- |\n| a\\|b | two lines |');
    expect(tableFromCells([['only one row', 'x']])).toBeNull();
    expect(tableFromCells([['a'], ['b']])).toBeNull();
  });
});
