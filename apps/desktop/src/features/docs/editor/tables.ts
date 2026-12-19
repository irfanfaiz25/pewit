import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';
import type { Align } from './tableGrid';

/**
 * Editing Markdown tables (15D, D-099). A table is read into rows of raw cell text (escapes such as
 * `\|` kept as typed), changed, and written back with its columns padded so the pipes line up. No
 * cell text is ever dropped: a row with more cells than the header widens the table instead.
 */

export interface TableModel {
  /** Where the table's text starts and ends in the document. */
  from: number;
  to: number;
  /** The header row first, then the body rows; every row has `align.length` cells. */
  rows: string[][];
  align: Align[];
}

/** Where the cursor is: `row` 0 is the header (the delimiter row counts as the header). */
export interface CellAt {
  row: number;
  col: number;
}

/** Cells of one row, raw: split on `|` that is not escaped, edges and spaces trimmed. */
export function rawCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (char === '\\' && i + 1 < text.length) {
      cell += char + text.charAt(i + 1);
      i += 1;
    } else if (char === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return left ? 'left' : null;
}

/** The table node the position is in. */
function tableNodeAt(state: EditorState, pos: number) {
  for (const side of [1, -1] as const) {
    for (
      let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(
        state,
      ).resolveInner(pos, side);
      node;
      node = node.parent
    ) {
      if (node.name === 'Table') return node;
    }
  }
  return null;
}

/** The table around `pos` (the cursor by default), read; null outside a table. */
export function tableAt(state: EditorState, pos = state.selection.main.head): TableModel | null {
  const node = tableNodeAt(state, pos);
  if (!node) return null;
  const first = state.doc.lineAt(node.from);
  const last = state.doc.lineAt(Math.max(node.from, node.to - 1));
  const lines: string[] = [];
  for (let n = first.number; n <= last.number; n += 1) lines.push(state.doc.line(n).text);
  const [head, delimiter, ...body] = lines;
  if (head === undefined || delimiter === undefined) return null;
  const header = rawCells(head);
  const marks = rawCells(delimiter);
  const bodyRows = body.filter((line) => line.trim() !== '').map(rawCells);
  const width = Math.max(header.length, ...bodyRows.map((row) => row.length));
  const pad = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? '');
  return {
    from: first.from,
    to: last.to,
    rows: [pad(header), ...bodyRows.map(pad)],
    align: Array.from({ length: width }, (_, i) => alignOf(marks[i] ?? '')),
  };
}

/** The cell the cursor is in. */
export function cellAt(state: EditorState, table: TableModel, pos = state.selection.main.head) {
  const line = state.doc.lineAt(pos);
  const lineIndex = line.number - state.doc.lineAt(table.from).number;
  const row = lineIndex <= 1 ? 0 : lineIndex - 1;
  const before = line.text.slice(0, pos - line.from);
  let pipes = 0;
  for (let i = 0; i < before.length; i += 1) {
    if (before.charAt(i) === '\\') i += 1;
    else if (before.charAt(i) === '|') pipes += 1;
  }
  const leading = line.text.trimStart().startsWith('|') ? 1 : 0;
  const col = Math.max(0, Math.min(pipes - leading, table.align.length - 1));
  return { row: Math.min(row, table.rows.length - 1), col };
}

/** The width a cell takes in the text, in the editor's units (UTF-16), so offsets stay exact. */
const widthOf = (text: string) => text.length;

/** The narrowest a column may be: room for `---` plus its alignment colons (`:---:`). */
const minWidth = (align: Align) => (align === 'center' ? 5 : align ? 4 : 3);

function columnWidths(table: TableModel): number[] {
  return table.align.map((align, col) =>
    Math.max(minWidth(align), ...table.rows.map((row) => widthOf(row[col] ?? ''))),
  );
}

function padCell(text: string, width: number, align: Align): string {
  const room = width - widthOf(text);
  if (room <= 0) return text;
  if (align === 'right') return ' '.repeat(room) + text;
  if (align === 'center') {
    const left = Math.floor(room / 2);
    return ' '.repeat(left) + text + ' '.repeat(room - left);
  }
  return text + ' '.repeat(room);
}

function delimiterCell(width: number, align: Align): string {
  if (align === 'center') return `:${'-'.repeat(width - 2)}:`;
  if (align === 'right') return `${'-'.repeat(width - 1)}:`;
  if (align === 'left') return `:${'-'.repeat(width - 1)}`;
  return '-'.repeat(width);
}

/** The table as Markdown, columns padded so the pipes line up. */
export function formatTable(table: TableModel): string {
  const widths = columnWidths(table);
  const line = (cells: string[]) =>
    `| ${cells.map((cell, col) => padCell(cell, widths[col] ?? 3, table.align[col] ?? null)).join(' | ')} |`;
  const [header = [], ...body] = table.rows;
  const delimiter = `| ${widths.map((width, col) => delimiterCell(width, table.align[col] ?? null)).join(' | ')} |`;
  return [line(header), delimiter, ...body.map(line)].join('\n');
}

/** Where a cell's text starts and ends in `formatTable`'s output. */
export function cellRange(table: TableModel, at: CellAt): { from: number; to: number } {
  const widths = columnWidths(table);
  const rowWidth = 4 + widths.reduce((sum, width) => sum + width, 0) + 3 * (widths.length - 1);
  const lineIndex = at.row === 0 ? 0 : at.row + 1;
  const lineStart = lineIndex * (rowWidth + 1);
  const cellStart = 2 + widths.slice(0, at.col).reduce((sum, width) => sum + width + 3, 0);
  const text = table.rows[at.row]?.[at.col] ?? '';
  const room = (widths[at.col] ?? 3) - widthOf(text);
  const align = table.align[at.col] ?? null;
  const lead = align === 'right' ? room : align === 'center' ? Math.floor(room / 2) : 0;
  const from = lineStart + cellStart + lead;
  return { from, to: from + text.length };
}

/**
 * Writes `table` back over its old text with the cursor in `at`: the cell's text selected when
 * `select` is true and it has text, otherwise at the end of its text.
 */
export function writeTable(table: TableModel, at: CellAt, select = false): TransactionSpec {
  const text = formatTable(table);
  const cell = cellRange(table, at);
  const anchor = table.from + cell.from;
  const head = table.from + cell.to;
  return {
    changes: { from: table.from, to: table.to, insert: text },
    selection:
      select && head > anchor ? EditorSelection.range(anchor, head) : EditorSelection.cursor(head),
    scrollIntoView: true,
  };
}

const emptyRow = (table: TableModel) => table.align.map(() => '');
const withRows = (table: TableModel, rows: string[][]): TableModel => ({ ...table, rows });

/** Tab: the next cell (Shift+Tab: the one before), adding a row after the last cell. */
export function moveCell(state: EditorState, forward: boolean): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const at = cellAt(state, table);
  const cols = table.align.length;
  let { row, col } = at;
  if (forward) {
    col += 1;
    if (col >= cols) {
      col = 0;
      row += 1;
    }
  } else {
    col -= 1;
    if (col < 0) {
      col = cols - 1;
      row -= 1;
    }
  }
  if (row < 0) return writeTable(table, { row: 0, col: 0 }, true);
  if (row >= table.rows.length) {
    return writeTable(withRows(table, [...table.rows, emptyRow(table)]), { row, col: 0 });
  }
  return writeTable(table, { row, col }, true);
}

/** Enter: the cell below, adding a row under the last one. */
export function cellBelow(state: EditorState): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const at = cellAt(state, table);
  const row = at.row + 1;
  if (row >= table.rows.length) {
    return writeTable(withRows(table, [...table.rows, emptyRow(table)]), { row, col: at.col });
  }
  return writeTable(table, { row, col: at.col });
}

/** A row above or below the cursor's (never above the header). */
export function addRow(state: EditorState, below: boolean): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const at = cellAt(state, table);
  const index = below || at.row === 0 ? at.row + 1 : at.row;
  const rows = [...table.rows];
  rows.splice(index, 0, emptyRow(table));
  return writeTable(withRows(table, rows), { row: index, col: at.col });
}

/** A column left or right of the cursor's. */
export function addColumn(state: EditorState, right: boolean): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const at = cellAt(state, table);
  const index = right ? at.col + 1 : at.col;
  const rows = table.rows.map((row) => {
    const next = [...row];
    next.splice(index, 0, '');
    return next;
  });
  const align = [...table.align];
  align.splice(index, 0, null);
  return writeTable({ ...table, rows, align }, { row: at.row, col: index });
}

/** Deletes the cursor's row; the header row is cleared instead, as a table needs one. */
export function deleteRow(state: EditorState): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const at = cellAt(state, table);
  if (at.row === 0) {
    return writeTable(withRows(table, [emptyRow(table), ...table.rows.slice(1)]), at);
  }
  const rows = table.rows.filter((_, index) => index !== at.row);
  return writeTable(withRows(table, rows), { row: Math.min(at.row, rows.length - 1), col: at.col });
}

/** Deletes the cursor's column; the last one deletes the table. */
export function deleteColumn(state: EditorState): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  if (table.align.length <= 1) return deleteTable(state);
  const at = cellAt(state, table);
  const rows = table.rows.map((row) => row.filter((_, index) => index !== at.col));
  const align = table.align.filter((_, index) => index !== at.col);
  return writeTable(
    { ...table, rows, align },
    { row: at.row, col: Math.min(at.col, align.length - 1) },
  );
}

/** Aligns the cursor's column. */
export function alignColumn(state: EditorState, align: Align): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const at = cellAt(state, table);
  const next = table.align.map((value, index) => (index === at.col ? align : value));
  return writeTable({ ...table, align: next }, at);
}

/** Takes the whole table out, with the cursor where it was. */
export function deleteTable(state: EditorState): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  const end = Math.min(state.doc.length, table.to + (table.to < state.doc.length ? 1 : 0));
  return {
    changes: { from: table.from, to: end },
    selection: EditorSelection.cursor(table.from),
    scrollIntoView: true,
  };
}

/** Lines the table up, when its text is not already lined up (null then). */
export function tidyTable(state: EditorState, pos: number): TransactionSpec | null {
  const table = tableAt(state, pos);
  if (!table) return null;
  const text = formatTable(table);
  if (text === state.sliceDoc(table.from, table.to)) return null;
  return { changes: { from: table.from, to: table.to, insert: text } };
}

/** Esc: the cursor goes to the line after the table (one is added when the table ends the text). */
export function leaveTable(state: EditorState): TransactionSpec | null {
  const table = tableAt(state);
  if (!table) return null;
  if (table.to >= state.doc.length) {
    return {
      changes: { from: table.to, insert: '\n\n' },
      selection: EditorSelection.cursor(table.to + 2),
      scrollIntoView: true,
    };
  }
  const next = state.doc.lineAt(table.to + 1);
  return { selection: EditorSelection.cursor(next.from), scrollIntoView: true };
}

/** A grid of `rows` lines (the header included) and `cols` columns, from pasted cells. */
export function tableFromCells(cells: string[][]): string | null {
  const width = Math.max(0, ...cells.map((row) => row.length));
  if (cells.length < 2 || width < 2) return null;
  const escape = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
  const rows = cells.map((row) => Array.from({ length: width }, (_, i) => escape(row[i] ?? '')));
  return formatTable({ from: 0, to: 0, rows, align: rows[0]?.map(() => null) ?? [] });
}

/** Rows of cells from an HTML table (Numbers, Excel, Google Sheets, a web page). Text only. */
export function cellsFromHtml(html: string): string[][] | null {
  if (!/<table[\s>]/i.test(html)) return null;
  // An inert document: nothing in it runs or loads, and only the cells' text is read.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  const rows = Array.from(table.rows, (row) =>
    Array.from(row.cells, (cell) => cell.textContent ?? ''),
  );
  return rows.length >= 2 ? rows : null;
}

/** Rows of cells from tab-separated text, as spreadsheets copy it. */
export function cellsFromTsv(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (lines.length < 2 || !lines.every((line) => line.includes('\t'))) return null;
  return lines.map((line) => line.split('\t'));
}

/** Where a cell's text ends in a table's own text (for a click on its grid). */
export function cellEndInSource(source: string, row: number, col: number): number {
  const lines = source.split('\n');
  const lineIndex = Math.min(row === 0 ? 0 : row + 1, lines.length - 1);
  const lineStart = lines.slice(0, lineIndex).reduce((sum, line) => sum + line.length + 1, 0);
  const line = lines[lineIndex] ?? '';
  const leading = line.trimStart().startsWith('|') ? 1 : 0;
  let pipes = 0;
  let cellStart = 0;
  let cellEnd = line.length;
  for (let i = 0; i < line.length; i += 1) {
    if (line.charAt(i) === '\\') {
      i += 1;
      continue;
    }
    if (line.charAt(i) !== '|') continue;
    pipes += 1;
    if (pipes === col + leading) cellStart = i + 1;
    if (pipes === col + leading + 1) {
      cellEnd = i;
      break;
    }
  }
  const text = line.slice(cellStart, cellEnd);
  return lineStart + cellStart + text.trimEnd().length;
}
