import { syntaxTree } from '@codemirror/language';
import { type EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { leaving } from './leaving';
import { cellEndInSource } from './tables';

export type Align = 'left' | 'center' | 'right' | null;

export interface ParsedTable {
  header: string[];
  align: Align[];
  rows: string[][];
}

/** Cells of one row: split on `|` that is not escaped as `\|`, edges and spaces trimmed. */
function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (char === '\\' && text.charAt(i + 1) === '|') {
      cell += '|';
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

/**
 * Reads a GitHub-style table (header row, delimiter row, body rows). Returns null for text that is
 * not one, for example a delimiter row with another number of cells than the header.
 */
export function parseTable(source: string): ParsedTable | null {
  const lines = source.split(/\r\n|\r|\n/);
  const [headLine, delimiterLine, ...bodyLines] = lines;
  if (headLine === undefined || delimiterLine === undefined) return null;
  const header = splitRow(headLine);
  const delimiter = splitRow(delimiterLine);
  if (delimiter.length !== header.length || !delimiter.every((cell) => /^:?-+:?$/.test(cell))) {
    return null;
  }
  const rows = bodyLines
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const cells = splitRow(line);
      // A short row is padded and a long one cut, as GitHub does.
      return header.map((_, index) => cells[index] ?? '');
    });
  return { header, align: delimiter.map(alignOf), rows };
}

/** `**bold**`, `*italic*`, `~~strike~~`, `` `code` `` and `[text](address)` inside a cell. */
const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)\s]+\))/g;

/**
 * The cell text as DOM nodes. Built only from text nodes and elements, never from HTML, so a cell
 * cannot add markup, scripts or handlers of its own. A link is drawn as a link but is not one.
 */
export function inlineNodes(text: string): Node[] {
  const nodes: Node[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    if (match.index > last) nodes.push(document.createTextNode(text.slice(last, match.index)));
    const wrap = (tag: string, cls: string | null, inner: string) => {
      const element = document.createElement(tag);
      if (cls) element.className = cls;
      element.textContent = inner;
      nodes.push(element);
    };
    if (token.startsWith('`')) wrap('code', 'cm-md-code', token.slice(1, -1));
    else if (token.startsWith('**')) wrap('strong', null, token.slice(2, -2));
    else if (token.startsWith('~~')) wrap('s', null, token.slice(2, -2));
    else if (token.startsWith('*')) wrap('em', null, token.slice(1, -1));
    else wrap('span', 'cm-md-link', token.slice(1, token.indexOf(']')));
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(document.createTextNode(text.slice(last)));
  return nodes;
}

const ROW_HEIGHT = 34;

/** The grid drawn instead of the markdown of a table. Clicking it puts the cursor in the table. */
export class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly table: ParsedTable,
  ) {
    super();
  }

  override eq(other: TableWidget) {
    return other.source === this.source;
  }

  override get estimatedHeight() {
    return (this.table.rows.length + 1) * ROW_HEIGHT;
  }

  override toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-table-wrap';
    const grid = document.createElement('table');
    grid.className = 'cm-md-table-grid';

    const cell = (tag: 'th' | 'td', text: string, align: Align, row: number, col: number) => {
      const element = document.createElement(tag);
      element.dataset.row = String(row);
      element.dataset.col = String(col);
      if (tag === 'th') element.scope = 'col';
      if (align) element.className = `cm-md-align-${align}`;
      element.append(...inlineNodes(text));
      return element;
    };
    const head = grid.createTHead().insertRow();
    this.table.header.forEach((text, index) => {
      head.append(cell('th', text, this.table.align[index] ?? null, 0, index));
    });
    const body = grid.createTBody();
    this.table.rows.forEach((row, rowIndex) => {
      const tr = body.insertRow();
      row.forEach((text, index) =>
        tr.append(cell('td', text, this.table.align[index] ?? null, rowIndex + 1, index)),
      );
    });
    wrap.append(grid);

    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault();
      // Into the cell that was clicked (or the first one): the table turns back into text there.
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-row]');
      const start = view.posAtDOM(wrap);
      const offset = target
        ? cellEndInSource(this.source, Number(target.dataset.row), Number(target.dataset.col))
        : 2;
      view.dispatch({
        selection: { anchor: Math.min(start + offset, view.state.doc.length) },
        scrollIntoView: true,
      });
      view.focus();
    });
    return wrap;
  }

  override ignoreEvent() {
    return true;
  }
}

/**
 * The grids to show: every table the selection is not in, whole lines only (a table inside a quote
 * or a list is left as styled text). Tables the cursor is in stay text, so they can be edited.
 */
export function buildTableGrids(state: EditorState): DecorationSet {
  const doc = state.doc;
  const ranges: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'Table') return;
      const { from, to } = node;
      const wholeLines = doc.lineAt(from).from === from && doc.lineAt(to).to === to;
      const touched = state.selection.ranges.some((range) => range.from <= to && range.to >= from);
      if (!wholeLines || touched) return false;
      const source = state.sliceDoc(from, to);
      const table = parseTable(leaving(state, source));
      if (table) {
        ranges.push(
          Decoration.replace({ widget: new TableWidget(source, table), block: true }).range(
            from,
            to,
          ),
        );
      }
      return false;
    },
  });
  return Decoration.set(ranges);
}

/** Block decorations have to come from a state field, not from a view plugin. */
export const tableGrids = StateField.define<DecorationSet>({
  create: buildTableGrids,
  update(value, transaction) {
    if (
      transaction.docChanged ||
      transaction.selection ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
    ) {
      return buildTableGrids(transaction.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
